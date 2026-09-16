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
import {
  activeView,
  endedView,
  panelView,
} from "../lib/trading/development-presentation.ts";
import * as externalIds from "../lib/trading/external-ids.ts";
import * as evaluationRules from "../lib/trading/evaluation-rules.ts";
import * as timezone from "../lib/trading/timezone.ts";

/*
 * Phase 5A — Development, through the real repository with only the Admin SDK boundary
 * replaced. No credentials and no live database.
 *
 * What is under test: that one active Development is a constraint the database enforces
 * rather than one this code remembers to check; that a frozen baseline never moves; that
 * what counts since the boundary is decided by the trade's own trading day and not by when
 * a review was typed; and that reading it costs the same on day one as in year three.
 */

const account: accounts.TradingAccount = {
  id: "account-1", name: "Cash", category: "cash", capitalKind: "cash",
  markets: ["stocks"], currency: "CAD", status: "active", broker: null,
  startingBalanceMinor: null, propFirm: null, accountSizeMinor: null, phase: null,
  lineageId: "account-1", sourceAccountId: null, timezone: "UTC", dayBoundaryMinutes: 0,
  dayRollupGeneration: "initial-v1",
  rules: null, externalIds: [], createdAt: "2026-01-02T10:00:00Z", updatedAt: "2026-01-02T10:00:00Z",
};

function harness(seed: Record<string, Record<string, unknown>> = {}) {
  const reads: string[] = [];
  /*
   * `data` is what the document holds afterwards; `payload` is what the write actually
   * named. They differ for an update, and the difference is the point — a test that a
   * write cannot reach a frozen field has to look at the payload.
   */
  const writes: {
    path: string;
    kind: string;
    data: Record<string, unknown> | undefined;
    payload: Record<string, unknown> | undefined;
  }[] = [];
  const errors: string[] = [];
  let beforeCommit: (() => void) | null = null;

  const store = new Map<string, Record<string, unknown>>([
    ["users/owner/accounts/account-1", structuredClone(account) as unknown as Record<string, unknown>],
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

  function ref(
    path: string,
    filters: unknown[][] = [],
    orders: { field: string; direction: string }[] = [],
    take: number | null = null,
    after: string | null = null,
  ) {
    return {
      path, filters, orders, take, after,
      id: path.split("/").at(-1)!,
      collection: (name: string) => ref(path + "/" + name),
      doc: (id = "gen-" + ++generated) => ref(path + "/" + id),
      where: (...filter: unknown[]) => ref(path, [...filters, filter], orders, take, after),
      orderBy: (field: string, direction = "asc") =>
        ref(path, filters, [...orders, { field, direction }], take, after),
      limit: (n: number) => ref(path, filters, orders, n, after),
      /* Paging by the last document of the previous page, as Firestore's cursor does. */
      startAfter: (doc: { id: string }) => ref(path, filters, orders, take, doc.id),
      get: async () => {
        reads.push(path);
        const matches = [...store.entries()].filter(([key, data]) =>
          key.startsWith(path + "/") && !key.slice(path.length + 1).includes("/") &&
          filters.every(([field, op, value]) => {
            const held = String(field).split(".").reduce<unknown>(
              (v, k) => (typeof v === "object" && v !== null ? (v as Record<string, unknown>)[k] : undefined),
              data as unknown,
            );
            const ordered = typeof held === "string" || typeof held === "number";
            if (op === ">") return ordered && (held as string) > (value as string);
            if (op === "<") return ordered && (held as string) < (value as string);
            if (op === ">=") return ordered && (held as string) >= (value as string);
            if (op === "<=") return ordered && (held as string) <= (value as string);
            if (op === "in") return Array.isArray(value) && value.includes(held);
            return held === value;
          }));
        const snapshot = (key: string, data?: Record<string, unknown>) => ({
          id: key.split("/").at(-1)!, exists: data !== undefined,
          data: () => (data === undefined ? undefined : structuredClone(data)),
        });
        for (const order of [...orders].reverse()) {
          const read = (row: readonly [string, Record<string, unknown>]) =>
            order.field === "__name__" ? row[0].split("/").at(-1)! : String(row[1][order.field] ?? "");
          matches.sort((a, b) =>
            order.direction === "desc" ? read(b).localeCompare(read(a)) : read(a).localeCompare(read(b)),
          );
        }
        const started = after === null
          ? matches
          : matches.slice(matches.findIndex(([key]) => key.split("/").at(-1) === after) + 1);
        const limited = take === null ? started : started.slice(0, take);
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
          set: (target: Ref, data: Record<string, unknown>, options?: { merge?: boolean }) =>
            pending.push({ kind: options?.merge ? "merge" : "set", ref: target, data }),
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

        /*
         * The commit, including the preconditions the server evaluates rather than the
         * caller. create() against a document that is already there is status 6,
         * ALREADY_EXISTS — which is the whole of how one active Development is enforced,
         * so the fake has to fail the same way the database does.
         */
        for (const mutation of pending) {
          if (mutation.kind === "create" && store.has(mutation.ref.path)) {
            const error = new Error(
              `6 ALREADY_EXISTS: entity already exists: ${mutation.ref.path}`,
            ) as Error & { code?: number };
            error.code = 6;
            throw error;
          }
          if (mutation.kind === "update" && !store.has(mutation.ref.path)) {
            const error = new Error("5 NOT_FOUND: no entity to update") as Error & { code?: number };
            error.code = 5;
            throw error;
          }
        }
        for (const mutation of pending) {
          const { path } = mutation.ref;
          const data = mutation.kind === "delete" ? undefined
            : mutation.kind === "update" || mutation.kind === "merge"
              ? { ...store.get(path), ...mutation.data }
              : mutation.data;
          put(path, data);
          writes.push({ path, kind: mutation.kind, data, payload: mutation.data });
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
        "@/lib/firestore/account-days",
        "@/lib/firestore/insights",
        "@/lib/firestore/development",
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
    development: load("@/lib/firestore/development") as typeof import("../lib/firestore/development.ts"),
    reviews: load("@/lib/firestore/reviews") as typeof import("../lib/firestore/reviews.ts"),
    trades: load("@/lib/firestore/trades") as typeof import("../lib/firestore/trades.ts"),
    store, put, reads, writes, errors,
    raceBeforeCommit(callback: () => void) {
      beforeCommit = callback;
    },
  };
}

const CLAIM = "users/owner/developmentState/active";
const RECORDS = "users/owner/development";

/** The repository runs in another realm, so its objects are not this realm's. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const draft = (over: Partial<development.DevelopmentDraft> = {}): development.DevelopmentDraft => ({
  title: "Stop hesitating on qualified setups",
  measure: { kind: "factor", factor: "hesitation" },
  scope: { kind: "all" },
  ...over,
});

const baseline = (over: Record<string, unknown> = {}): development.Baseline => ({
  state: "measured", hits: 24, of: 60,
  window: {
    tradesRead: 70, reviewsRead: 60, truncated: false,
    oldestTradingDay: "2026-01-02", newestTradingDay: "2026-09-19",
    boundaries: [{ accountId: "account-1", boundaryDay: "2026-09-20" }],
  },
  capturedAt: "2026-09-20T12:00:00.000Z",
  ...over,
} as development.Baseline);

const START = "2026-09-20T12:00:00.000Z";

/** A stored Development that reads as active, for seeding a claim somebody else holds. */
function activeRecord(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: "Already running",
    origin: { kind: "declared" },
    measure: { kind: "factor", factor: "hesitation" },
    scope: { kind: "all" },
    startedAt: START,
    baseline: plain(baseline()),
    counters: { generation: "g", seq: 0, reviewsSince: 0, hitsSince: 0, stale: false },
    state: "active",
    closedAt: null,
    closingNote: null,
    revision: 1,
    createdAt: START,
    updatedAt: START,
    ...over,
  };
}

/* ─────────────────────────────────────────────────────── one active thing ───── */

describe("beginning a Development", () => {
  it("writes the record and claims the slot in one commit", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);

    assert.equal(started.state, "active");
    assert.equal(started.revision, 1);
    assert.deepEqual(plain(started.counters), {
      generation: started.counters!.generation, seq: 0, reviewsSince: 0, hitsSince: 0, stale: false,
    });
    assert.ok(h.store.has(`${RECORDS}/${started.id}`));
    assert.deepEqual(h.store.get(CLAIM), { developmentId: started.id, claimedAt: START });
    assert.deepEqual(
      h.writes.map((write) => write.kind),
      ["create", "create"],
      "nothing is overwritten on the way in",
    );
  });

  /*
   * The invariant, tested the only way that means anything: not by calling start twice in
   * sequence, but by letting somebody else's whole Development — record and claim — land
   * after this transaction has read and before it commits. A read-then-check would pass
   * this test wrongly. The precondition is evaluated at commit, so it cannot.
   */
  it("loses honestly to a Development that lands mid-flight", async () => {
    const h = harness();
    h.raceBeforeCommit(() => {
      h.put(`${RECORDS}/theirs`, activeRecord());
      h.put(CLAIM, { developmentId: "theirs", claimedAt: START });
    });

    await assert.rejects(
      h.development.startDevelopment("owner", draft(), baseline(), START),
      (error: Error) => error instanceof h.development.DevelopmentConflictError,
    );
    assert.deepEqual(h.store.get(CLAIM), { developmentId: "theirs", claimedAt: START });
    assert.deepEqual(
      [...h.store.keys()].filter((key) => key.startsWith(`${RECORDS}/`)),
      [`${RECORDS}/theirs`],
      "the loser wrote nothing at all",
    );
  });

  it("leaves no Development behind when it loses the claim", async () => {
    const h = harness({
      [`${RECORDS}/already-running`]: activeRecord(),
      [CLAIM]: { developmentId: "already-running", claimedAt: START },
    });

    await assert.rejects(
      h.development.startDevelopment("owner", draft(), baseline(), START),
      (error: Error) => error instanceof h.development.DevelopmentConflictError,
    );
    assert.deepEqual(
      [...h.store.keys()].filter((key) => key.startsWith(`${RECORDS}/`)),
      [`${RECORDS}/already-running`],
      "a record with no claim would be invisible to the page",
    );
  });

  /*
   * A claim naming nothing is a dead end, not a Development: the page reads it as nothing
   * active, so there is no record to close, and an absolute precondition would refuse
   * every attempt to start for ever. It is taken over rather than obeyed.
   */
  it("takes over a claim left behind by a record that is gone", async () => {
    const h = harness({ [CLAIM]: { developmentId: "vanished", claimedAt: START } });

    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    assert.deepEqual(h.store.get(CLAIM), { developmentId: started.id, claimedAt: START });
    assert.equal((await h.development.readCurrentDevelopment("owner"))!.development.id, started.id);
  });

  it("takes over a claim left behind by a record that has already ended", async () => {
    const h = harness({
      [`${RECORDS}/finished`]: { ...activeRecord(), state: "completed", closedAt: START, revision: 2 },
      [CLAIM]: { developmentId: "finished", claimedAt: START },
    });

    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    assert.deepEqual(h.store.get(CLAIM), { developmentId: started.id, claimedAt: START });
    assert.equal(
      h.store.get(`${RECORDS}/finished`)!.state,
      "completed",
      "the finished record is not touched by the takeover",
    );
  });

  /* Corruption is surfaced, not routed around: a second record beside it would orphan it. */
  it("refuses to take over a claim naming a record it cannot read", async () => {
    const h = harness({
      [`${RECORDS}/broken`]: { ...activeRecord(), measure: { kind: "pnl" } },
      [CLAIM]: { developmentId: "broken", claimedAt: START },
    });

    await assert.rejects(
      h.development.startDevelopment("owner", draft(), baseline(), START),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
    assert.deepEqual(
      [...h.store.keys()].filter((key) => key.startsWith(`${RECORDS}/`)),
      [`${RECORDS}/broken`],
    );
  });

  /*
   * Two tabs both finding the same dead claim. The takeover reads the claim and the record
   * it names inside the transaction, so the second commit is aborted and retried against
   * what the first one left — which is a live Development, and is refused.
   */
  it("still admits only one when two takeovers race the same dead claim", async () => {
    const h = harness({ [CLAIM]: { developmentId: "vanished", claimedAt: START } });

    h.raceBeforeCommit(() => {
      h.put(`${RECORDS}/theirs`, activeRecord());
      h.put(CLAIM, { developmentId: "theirs", claimedAt: START });
    });

    await assert.rejects(
      h.development.startDevelopment("owner", draft(), baseline(), START),
      (error: Error) => error instanceof h.development.DevelopmentConflictError,
    );
    assert.deepEqual(h.store.get(CLAIM), { developmentId: "theirs", claimedAt: START });
  });

  it("starts again once the slot is free", async () => {
    const h = harness();
    const first = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await h.development.closeDevelopment("owner", first.id, {
      state: "completed", expectedRevision: 1,
    });

    const second = await h.development.startDevelopment("owner", draft({ title: "Next" }), null, START);
    assert.notEqual(second.id, first.id, "a new boundary is a new record");
    assert.equal(h.store.get(`${RECORDS}/${first.id}`)!.state, "completed");
  });
});

/* ───────────────────────────────────────────────── what may not be stored ───── */

describe("what a Development may be", () => {
  it("accepts one Vertsai cannot measure, with no baseline and no counters", async () => {
    const h = harness();
    const started = await h.development.startDevelopment(
      "owner", draft({ title: "Execute my L Shape without hesitation", measure: null }), null, START,
    );

    assert.equal(started.measure, null);
    assert.equal(started.counters, null, "no proxy is invented to produce a number");
    assert.equal(started.baseline, null);
  });

  /* A figure with nothing to be a baseline of is a number that can only mislead. */
  it("refuses a baseline for a Development it does not measure", async () => {
    const h = harness();
    await assert.rejects(
      h.development.startDevelopment("owner", draft({ measure: null }), baseline(), START),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
    assert.deepEqual(h.writes, []);
  });

  it("refuses a measure it does not support, and None among them", async () => {
    const h = harness();
    for (const measure of [{ kind: "setup" }, { kind: "factor", factor: "none" }, { kind: "pnl" }]) {
      await assert.rejects(
        h.development.startDevelopment(
          "owner", draft({ measure: measure as development.Measure }), null, START,
        ),
        (error: Error) => error instanceof h.development.MalformedDevelopmentError,
        JSON.stringify(measure),
      );
    }
  });

  it("refuses a scope it cannot resolve to an account of this trader's", async () => {
    const h = harness();
    await assert.rejects(
      h.development.startDevelopment(
        "owner",
        draft({ scope: { kind: "account", accountId: "../../stranger" } as development.DevelopmentScope }),
        null, START,
      ),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
  });
});

/* ────────────────────────────────────────────────────────────── the reading ───── */

describe("reading what a trader is working on", () => {
  it("costs two flat document reads however long they have been at it", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    for (let n = 0; n < 40; n += 1) {
      h.put(`${RECORDS}/old-${n}`, {
        ...plain(started), state: "completed", closedAt: START, revision: 2,
      });
    }
    h.reads.length = 0;

    const current = await h.development.readCurrentDevelopment("owner");
    assert.equal(current?.development.id, started.id);
    assert.deepEqual(h.reads, [CLAIM, `${RECORDS}/${started.id}`], "no query, and no scan");
  });

  it("reports nothing rather than failing when the claim dangles", async () => {
    const h = harness({ [CLAIM]: { developmentId: "vanished", claimedAt: START } });
    assert.equal(await h.development.readCurrentDevelopment("owner"), null);
  });

  it("refuses the page rather than misrepresent a record it cannot read", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.put(`${RECORDS}/${started.id}`, {
      ...h.store.get(`${RECORDS}/${started.id}`)!, state: "sideways",
    });

    await assert.rejects(
      h.development.readCurrentDevelopment("owner"),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
    assert.deepEqual(h.errors, [
      `[development] malformed document ${started.id}: invalid or missing field: state`,
    ]);
  });

  it("reports nothing when the claim names something already closed", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.put(`${RECORDS}/${started.id}`, {
      ...h.store.get(`${RECORDS}/${started.id}`)!, state: "retired", closedAt: START,
    });

    assert.equal(await h.development.readCurrentDevelopment("owner"), null);
  });

  it("says what the record since supports, and why it does not yet", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);

    const fresh = await h.development.readCurrentDevelopment("owner");
    assert.equal(fresh!.reading!.remarkable, false);
    assert.ok(fresh!.reading!.vetoes.includes("too-few-since"));
    assert.deepEqual(plain(fresh!.reading!.before), { value: 0.4, of: 60, count: 24 });

    h.put(`${RECORDS}/${started.id}`, {
      ...h.store.get(`${RECORDS}/${started.id}`)!,
      counters: { generation: "g", seq: 40, reviewsSince: 40, hitsSince: 4, stale: false },
    });
    const later = await h.development.readCurrentDevelopment("owner");
    assert.equal(later!.reading!.remarkable, true);
    assert.equal(later!.reading!.direction, "less");
  });

  it("offers no reading at all for a Development it does not measure", async () => {
    const h = harness();
    await h.development.startDevelopment("owner", draft({ measure: null }), null, START);

    const current = await h.development.readCurrentDevelopment("owner");
    assert.equal(current!.reading, null);
  });

  it("never leaves the uid it was given", async () => {
    const h = harness({
      "users/stranger/developmentState/active": { developmentId: "theirs", claimedAt: START },
      "users/stranger/development/theirs": { title: "Not mine" },
    });
    await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.reads.length = 0;

    await h.development.readCurrentDevelopment("owner");
    for (const path of h.reads) assert.match(path, /^users\/owner\//);
  });

  /* A trader's own record handed back wrong is worse than not handed back. */
  it("refuses a record it cannot read whole, and logs no values", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.put(`${RECORDS}/${started.id}`, {
      ...h.store.get(`${RECORDS}/${started.id}`)!, adherenceWasHere: true, measure: { kind: "pnl" },
    });

    await assert.rejects(
      h.development.getDevelopment("owner", started.id),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
    assert.deepEqual(h.errors, [`[development] malformed document ${started.id}: invalid or missing field: measure`]);
  });

  it("refuses a baseline whose hits exceed what it counted", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.put(`${RECORDS}/${started.id}`, {
      ...h.store.get(`${RECORDS}/${started.id}`)!,
      baseline: { ...plain(baseline()), hits: 61, of: 60 },
    });

    await assert.rejects(
      h.development.getDevelopment("owner", started.id),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
  });
});

/* ────────────────────────────────────────────────────────────────── ending ───── */

describe("ending a Development", () => {
  it("closes the record and releases the slot together", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.writes.length = 0;

    await h.development.closeDevelopment("owner", started.id, {
      state: "completed", closingNote: "  Held it for six weeks.  ", expectedRevision: 1,
    });

    const stored = h.store.get(`${RECORDS}/${started.id}`)!;
    assert.equal(stored.state, "completed");
    assert.equal(stored.closingNote, "Held it for six weeks.");
    assert.equal(stored.revision, 2);
    assert.ok(typeof stored.closedAt === "string");
    assert.equal(h.store.has(CLAIM), false);
    /*
     * An update, not a whole-document write: the frozen fields are not in the payload at
     * all, so ending a Development cannot reach them even by accident.
     */
    assert.deepEqual(h.writes.map((write) => write.kind).sort(), ["delete", "update"]);
    const written = h.writes.find((write) => write.kind === "update")!;
    assert.deepEqual(
      Object.keys(written.payload ?? {}).sort(),
      ["closedAt", "closingNote", "revision", "state", "updatedAt"],
      "and names nothing else",
    );
  });

  it("retires as readily as it completes", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await h.development.closeDevelopment("owner", started.id, {
      state: "retired", expectedRevision: 1,
    });
    assert.equal(h.store.get(`${RECORDS}/${started.id}`)!.state, "retired");
    assert.equal(h.store.get(`${RECORDS}/${started.id}`)!.closingNote, null);
  });

  /* The frozen half of the comparison is what makes the comparison mean anything. */
  it("leaves the baseline, measure, scope and boundary exactly as they were", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const before = plain(h.store.get(`${RECORDS}/${started.id}`)!);

    await h.development.closeDevelopment("owner", started.id, {
      state: "completed", expectedRevision: 1,
    });

    const after = plain(h.store.get(`${RECORDS}/${started.id}`)!);
    for (const field of ["baseline", "measure", "scope", "startedAt", "counters", "createdAt"]) {
      assert.deepEqual(after[field], before[field], field);
    }
  });

  it("refuses a stale revision, and changes nothing", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.writes.length = 0;

    await assert.rejects(
      h.development.closeDevelopment("owner", started.id, { state: "completed", expectedRevision: 7 }),
      (error: Error) => error instanceof h.development.DevelopmentConflictError,
    );
    assert.deepEqual(h.writes, []);
    assert.ok(h.store.has(CLAIM), "a failed close does not free the slot");
  });

  it("cannot reopen or re-close what has already ended", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await h.development.closeDevelopment("owner", started.id, { state: "completed", expectedRevision: 1 });

    await assert.rejects(
      h.development.closeDevelopment("owner", started.id, { state: "retired", expectedRevision: 2 }),
      (error: Error) => error instanceof h.development.DevelopmentConflictError,
    );
    assert.equal(h.store.get(`${RECORDS}/${started.id}`)!.state, "completed");
  });

  /*
   * The trader's single slot is not this transaction's to give away. Closing an old record
   * whose claim has already moved on must not release the claim the new one holds.
   */
  it("never releases a claim that has moved on to something else", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.put(CLAIM, { developmentId: "something-else", claimedAt: START });

    await h.development.closeDevelopment("owner", started.id, { state: "retired", expectedRevision: 1 });
    assert.deepEqual(h.store.get(CLAIM), { developmentId: "something-else", claimedAt: START });
  });

  it("says plainly when there is nothing there to close", async () => {
    const h = harness();
    await assert.rejects(
      h.development.closeDevelopment("owner", "never-existed", { state: "completed", expectedRevision: 1 }),
      (error: Error) => error instanceof h.development.DevelopmentMissingError,
    );
  });

  it("refuses a closing note longer than a note", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await assert.rejects(
      h.development.closeDevelopment("owner", started.id, {
        state: "completed", closingNote: "x".repeat(1001), expectedRevision: 1,
      }),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
  });
});

/* ──────────────────────────────────────────────────────────────── rewording ───── */

describe("rewording what is being worked on", () => {
  it("changes the words and nothing the counting depends on", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const before = plain(h.store.get(`${RECORDS}/${started.id}`)!);

    await h.development.renameDevelopment("owner", started.id, "  Wait for the reclaim  ", 1);

    const after = plain(h.store.get(`${RECORDS}/${started.id}`)!);
    assert.equal(after.title, "Wait for the reclaim");
    assert.equal(after.revision, 2);
    for (const field of ["baseline", "measure", "scope", "startedAt", "counters"]) {
      assert.deepEqual(after[field], before[field], field);
    }
    assert.deepEqual(
      h.writes.filter((write) => write.path.startsWith(RECORDS)).at(-1)!.kind,
      "update",
      "only the fields being changed are even in the write",
    );
  });

  it("refuses to reword a stale read, or something already ended", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);

    await assert.rejects(
      h.development.renameDevelopment("owner", started.id, "Later", 9),
      (error: Error) => error instanceof h.development.DevelopmentConflictError,
    );

    await h.development.closeDevelopment("owner", started.id, { state: "completed", expectedRevision: 1 });
    await assert.rejects(
      h.development.renameDevelopment("owner", started.id, "Later", 2),
      (error: Error) => error instanceof h.development.DevelopmentConflictError,
    );
  });

  it("refuses an empty rewording", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await assert.rejects(
      h.development.renameDevelopment("owner", started.id, "   ", 1),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
  });
});

/* ───────────────────────────────────────────────────────────── the baseline ───── */

const TRADES = "users/owner/trades";
const REVIEWS = "users/owner/reviews";

function seedTrade(
  h: ReturnType<typeof harness>,
  id: string,
  tradingDay: string,
  over: Record<string, unknown> = {},
) {
  h.put(`${TRADES}/${id}`, { accountId: "account-1", tradingDay, netPnlMinor: 1000, ...over });
}

function seedReview(h: ReturnType<typeof harness>, id: string, over: Record<string, unknown> = {}) {
  h.put(`${REVIEWS}/${id}`, {
    adherence: "yes", execution: "clean", factors: ["hesitation"],
    revision: 1, createdAt: "2026-01-03T00:00:00Z", updatedAt: "2026-01-03T00:00:00Z", ...over,
  });
}

/** n reviewed trades before the boundary, hitting the measure every `hitEvery`th time. */
function seedHistory(h: ReturnType<typeof harness>, n: number, hitEvery = 2) {
  for (let i = 0; i < n; i += 1) {
    const day = `2026-09-${String((i % 19) + 1).padStart(2, "0")}`;
    seedTrade(h, `t${i}`, day);
    seedReview(h, `t${i}`, { factors: i % hitEvery === 0 ? ["hesitation"] : ["fomo"] });
  }
}

/** A baseline that must have been measurable, narrowed by asserting that it was. */
function measured(baseline: development.Baseline | null) {
  assert.ok(baseline);
  assert.equal(baseline.state, "measured");
  if (baseline.state !== "measured") throw new Error("not measured");
  return plain(baseline);
}

describe("what the record said before the commitment", () => {
  it("counts only reviewed trades dated before the boundary", async () => {
    const h = harness();
    seedHistory(h, 24);
    seedTrade(h, "after-1", "2026-09-25");
    seedReview(h, "after-1");
    seedTrade(h, "on-the-day", "2026-09-20");
    seedReview(h, "on-the-day");

    const captured = await h.development.captureBaseline("owner", draft(), START);
    assert.equal(captured!.state, "measured");
    assert.equal(captured!.of, 24, "the boundary day itself is already since, not before");
    assert.equal(measured(captured).hits, 12);
  });

  it("counts an unreviewed trade toward what was read, never toward the rate", async () => {
    const h = harness();
    seedHistory(h, 22);
    seedTrade(h, "unreviewed", "2026-09-04");

    const captured = await h.development.captureBaseline("owner", draft(), START);
    assert.equal(captured!.window.tradesRead, 23);
    assert.equal(captured!.window.reviewsRead, 22);
    assert.equal(captured!.of, 22);
  });

  /* Not an absence, and not a refusal to start. A trader may begin with almost nothing. */
  it("says plainly when there is not enough history to be a before", async () => {
    const h = harness();
    seedHistory(h, 6);

    const captured = await h.development.captureBaseline("owner", draft(), START);
    assert.equal(captured!.state, "insufficient");
    assert.equal(captured!.of, 6);

    const started = await h.development.declareDevelopment("owner", draft(), START);
    assert.equal(started.baseline!.state, "insufficient");
    assert.equal(started.state, "active", "a thin record is a place to start, not a disqualification");
  });

  it("keeps the record of what it read, so a later import can be reconciled against it", async () => {
    const h = harness();
    seedHistory(h, 24);

    const captured = await h.development.captureBaseline("owner", draft(), START);
    assert.deepEqual(plain(captured!.window.boundaries), [
      { accountId: "account-1", boundaryDay: "2026-09-20" },
    ]);
    assert.equal(captured!.window.oldestTradingDay, "2026-09-01");
    assert.equal(captured!.window.newestTradingDay, "2026-09-19");
    assert.equal(captured!.window.truncated, false);
    assert.equal(captured!.capturedAt, START);
  });

  /*
   * The same ceiling Insights reads to, and the same honesty about it: a bounded answer
   * has to be able to say it is bounded rather than implying a lifetime.
   */
  it("stops at the ceiling and says the window was bounded", async () => {
    const h = harness();
    seedHistory(h, development.BASELINE_TRADES + 5);

    const captured = await h.development.captureBaseline("owner", draft(), START);
    assert.equal(captured!.window.truncated, true);
    assert.ok(captured!.window.tradesRead <= development.BASELINE_TRADES);
  });

  it("reads each trade once and its review once, and nothing else", async () => {
    const h = harness();
    seedHistory(h, 24);
    h.reads.length = 0;

    await h.development.captureBaseline("owner", draft(), START);
    const reviewReads = h.reads.filter((path) => path.startsWith(REVIEWS));
    assert.equal(reviewReads.length, 24, "one batched get, one entry per trade in the window");
    assert.equal(new Set(reviewReads).size, 24);
  });

  it("counts only the accounts the scope covers", async () => {
    const h = harness();
    h.put("users/owner/accounts/account-2", {
      ...plain(account), id: "account-2", timezone: "UTC", dayBoundaryMinutes: 0,
    });
    seedHistory(h, 21);
    for (let i = 0; i < 30; i += 1) {
      seedTrade(h, `other-${i}`, "2026-09-10", { accountId: "account-2" });
      seedReview(h, `other-${i}`);
    }

    const scoped = await h.development.captureBaseline(
      "owner", draft({ scope: { kind: "account", accountId: "account-1" } }), START,
    );
    assert.equal(scoped!.of, 21);
    assert.deepEqual(plain(scoped!.window.boundaries), [
      { accountId: "account-1", boundaryDay: "2026-09-20" },
    ]);
  });

  /*
   * Two accounts that genuinely disagree about which day it is. The instant is frozen once
   * and each account's cut derived from it — a single trader-wide date could only be right
   * for one of them.
   */
  it("derives a separate cut for each account a trader-wide scope covers", async () => {
    const h = harness();
    h.put("users/owner/accounts/futures", {
      ...plain(account), id: "futures", timezone: "America/Chicago", dayBoundaryMinutes: 17 * 60,
    });
    seedTrade(h, "london", "2026-09-20", { accountId: "account-1" });
    seedReview(h, "london");
    seedTrade(h, "chicago", "2026-09-20", { accountId: "futures" });
    seedReview(h, "chicago");

    const captured = await h.development.captureBaseline("owner", draft(), START);
    const cuts = Object.fromEntries(
      plain(captured!.window.boundaries).map((entry) => [entry.accountId, entry.boundaryDay]),
    );
    assert.equal(cuts["account-1"], "2026-09-20", "midnight UTC: the commitment falls on the 20th");
    assert.equal(cuts.futures, "2026-09-20", "07:00 Chicago is still before the 17:00 roll");
    assert.equal(captured!.window.tradesRead, 0, "both trades are on their own boundary day");
  });

  /* A cut guessed from a default would reclassify history on an unreadable field. */
  it("contributes nothing for an account whose boundary cannot be read", async () => {
    const h = harness();
    h.put("users/owner/accounts/broken", { id: "broken", timezone: "Mars/Olympus", dayBoundaryMinutes: 0 });
    seedHistory(h, 21);
    for (let i = 0; i < 30; i += 1) {
      seedTrade(h, `broken-${i}`, "2026-09-10", { accountId: "broken" });
      seedReview(h, `broken-${i}`);
    }

    const captured = await h.development.captureBaseline("owner", draft(), START);
    assert.equal(captured!.of, 21);
    assert.equal(
      plain(captured!.window.boundaries).some((entry) => entry.accountId === "broken"),
      false,
    );
  });

  it("is a plain empty before when the trader has no history at all", async () => {
    const h = harness();
    const captured = await h.development.captureBaseline("owner", draft(), START);
    assert.equal(captured!.state, "insufficient");
    assert.equal(captured!.of, 0);
    assert.equal(captured!.window.oldestTradingDay, null);
  });

  it("has no baseline at all for a Development it does not measure", async () => {
    const h = harness();
    seedHistory(h, 40);
    h.reads.length = 0;

    assert.equal(await h.development.captureBaseline("owner", draft({ measure: null }), START), null);
    assert.deepEqual(h.reads, [], "nothing is read for a figure that would mean nothing");
  });

  it("reads each measure off its own field", async () => {
    const h = harness();
    for (let i = 0; i < 20; i += 1) {
      seedTrade(h, `t${i}`, "2026-09-10");
      seedReview(h, `t${i}`, {
        adherence: i < 5 ? "yes" : "no",
        execution: i < 8 ? "clean" : "poor",
        factors: ["fomo"],
      });
    }

    const adherence = await h.development.captureBaseline("owner", draft({ measure: { kind: "adherence" } }), START);
    const execution = await h.development.captureBaseline("owner", draft({ measure: { kind: "execution" } }), START);
    assert.equal(measured(adherence).hits, 5);
    assert.equal(measured(execution).hits, 8);
  });

  /* One damaged answer costs its own measure and no more. */
  it("keeps what a review still says when one of its answers cannot be read", async () => {
    const h = harness();
    for (let i = 0; i < 20; i += 1) {
      seedTrade(h, `t${i}`, "2026-09-10");
      seedReview(h, `t${i}`, { factors: ["hesitation", "none"] });
    }

    const factor = await h.development.captureBaseline("owner", draft(), START);
    assert.equal(measured(factor).hits, 0, "a self-contradicting set names nothing");

    const adherence = await h.development.captureBaseline("owner", draft({ measure: { kind: "adherence" } }), START);
    assert.equal(measured(adherence).hits, 20, "what they said about adherence is untouched");
  });

  it("never leaves the uid it was given", async () => {
    const h = harness();
    seedHistory(h, 24);
    h.put("users/stranger/trades/x1", { accountId: "account-1", tradingDay: "2026-09-01" });
    h.put("users/stranger/reviews/x1", { adherence: "yes", execution: "clean", factors: ["hesitation"] });
    h.reads.length = 0;

    const captured = await h.development.captureBaseline("owner", draft(), START);
    assert.equal(captured!.of, 24);
    for (const path of h.reads) assert.match(path, /^users\/owner\//);
  });

  it("carries no money into the frozen figure", async () => {
    const h = harness();
    seedHistory(h, 24);
    const captured = await h.development.captureBaseline("owner", draft(), START);
    assert.doesNotMatch(JSON.stringify(plain(captured!)), /pnl|currency|Minor|\$/i);
  });
});

/* ────────────────────────────────────────────── the count and the reviews ───── */

/** The active Development's counters, as stored. */
function counters(h: ReturnType<typeof harness>, id: string) {
  return plain(h.store.get(`${RECORDS}/${id}`)!.counters as development.DevelopmentCounters);
}

/** A trade and a saved review of it, written through the real repository. */
async function reviewed(
  h: ReturnType<typeof harness>,
  id: string,
  tradingDay: string,
  over: Partial<review.ReviewDraft> = {},
  accountId = "account-1",
) {
  seedTrade(h, id, tradingDay, { accountId });
  await h.reviews.saveReview(
    "owner", id,
    { adherence: "yes", execution: "clean", factors: ["hesitation"], wentWell: null, differently: null, mindset: null, ...over },
    null,
  );
}

describe("what a review does to the running count", () => {
  it("counts a review of a trade dated on or after the boundary", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);

    await reviewed(h, "t1", "2026-09-21");
    assert.deepEqual(counters(h, started.id), {
      generation: started.counters!.generation, seq: 1, reviewsSince: 1, hitsSince: 1, stale: false,
    });

    await reviewed(h, "t2", "2026-09-20", { factors: ["fomo"] });
    assert.deepEqual(counters(h, started.id), {
      generation: started.counters!.generation, seq: 2, reviewsSince: 2, hitsSince: 1, stale: false,
    });
  });

  /*
   * The one that matters most. A trader importing February's trades in October is filling
   * in history, not producing evidence about a commitment made in September — and the
   * moment a review was typed says nothing about which period it describes.
   */
  it("ignores a review written today about a trade dated before the boundary", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);

    await reviewed(h, "imported", "2026-02-04");
    assert.deepEqual(counters(h, started.id), plain(started.counters!), "nothing moved at all");
  });

  it("moves only the hit when an edit changes the answer", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await reviewed(h, "t1", "2026-09-21");

    await h.reviews.saveReview(
      "owner", "t1",
      { adherence: "yes", execution: "clean", factors: ["fomo"], wentWell: null, differently: null, mindset: null },
      1,
    );
    assert.equal(counters(h, started.id).reviewsSince, 1);
    assert.equal(counters(h, started.id).hitsSince, 0);

    await h.reviews.saveReview(
      "owner", "t1",
      { adherence: "yes", execution: "clean", factors: ["hesitation"], wentWell: null, differently: null, mindset: null },
      2,
    );
    assert.equal(counters(h, started.id).hitsSince, 1);
  });

  it("does not touch the count when an edit changes nothing the measure reads", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await reviewed(h, "t1", "2026-09-21");
    const before = counters(h, started.id);

    await h.reviews.saveReview(
      "owner", "t1",
      { adherence: "yes", execution: "clean", factors: ["hesitation"], wentWell: "Better", differently: null, mindset: null },
      1,
    );
    assert.deepEqual(counters(h, started.id), before, "the sequence does not advance for nothing");
  });

  it("reads each measure off its own field", async () => {
    const h = harness();
    const adherence = await h.development.startDevelopment(
      "owner", draft({ measure: { kind: "adherence" } }), baseline(), START,
    );
    await reviewed(h, "t1", "2026-09-21", { adherence: "partly" });
    assert.equal(counters(h, adherence.id).reviewsSince, 1);
    assert.equal(counters(h, adherence.id).hitsSince, 0, "partly is not yes");

    await reviewed(h, "t2", "2026-09-21", { adherence: "yes" });
    assert.equal(counters(h, adherence.id).hitsSince, 1);
  });

  it("counts only the accounts the scope covers", async () => {
    const h = harness();
    h.put("users/owner/accounts/account-2", { ...plain(account), id: "account-2" });
    const started = await h.development.startDevelopment(
      "owner", draft({ scope: { kind: "account", accountId: "account-1" } }), baseline(), START,
    );

    await reviewed(h, "mine", "2026-09-21", {}, "account-1");
    await reviewed(h, "theirs", "2026-09-21", {}, "account-2");
    assert.equal(counters(h, started.id).reviewsSince, 1);
  });

  /*
   * A trader reviewing a trade came to write the review. A Development is a summary of
   * reviews, and losing a summary is recoverable by a rebuild — refusing the write is not.
   */
  it("still saves the review when there is nothing active, or nothing measured", async () => {
    const h = harness();
    await reviewed(h, "t1", "2026-09-21");
    assert.ok(h.store.has(`${REVIEWS}/t1`));

    await h.development.startDevelopment("owner", draft({ measure: null }), null, START);
    await reviewed(h, "t2", "2026-09-21");
    assert.ok(h.store.has(`${REVIEWS}/t2`));
  });

  it("still saves the review when the Development cannot be read", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.put(`${RECORDS}/${started.id}`, {
      ...h.store.get(`${RECORDS}/${started.id}`)!, measure: { kind: "pnl" },
    });

    const before = plain(h.store.get(`${RECORDS}/${started.id}`)!);
    await reviewed(h, "t1", "2026-09-21");

    assert.ok(h.store.has(`${REVIEWS}/t1`), "the reflection is the thing they came to write");
    assert.deepEqual(h.errors, [
      `[development] malformed document ${started.id}: invalid or missing field: measure`,
    ]);
    /*
     * Tolerance stops at not blocking the write. A record Vertsai could not read must not
     * come back holding a count it derived anyway — that would turn a malformed document
     * into evidence, which is the one thing tolerance may not buy.
     */
    assert.deepEqual(
      plain(h.store.get(`${RECORDS}/${started.id}`)!),
      before,
      "nothing was written to a record that could not be read",
    );
  });

  it("costs one extra read when nothing is active, and two when something is", async () => {
    const h = harness();
    seedTrade(h, "t1", "2026-09-21");
    h.reads.length = 0;
    await h.reviews.saveReview(
      "owner", "t1",
      { adherence: "yes", execution: "clean", factors: [], wentWell: null, differently: null, mindset: null },
      null,
    );
    const idle = h.reads.length;
    assert.equal(h.reads.filter((path) => path === CLAIM).length, 1);
    assert.equal(h.reads.filter((path) => path.startsWith(`${RECORDS}/`)).length, 0);

    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    seedTrade(h, "t2", "2026-09-21");
    h.reads.length = 0;
    await h.reviews.saveReview(
      "owner", "t2",
      { adherence: "yes", execution: "clean", factors: [], wentWell: null, differently: null, mindset: null },
      null,
    );
    assert.equal(h.reads.length, idle + 1, "the Development itself, and nothing more");
    assert.equal(h.reads.filter((path) => path === `${RECORDS}/${started.id}`).length, 1);
    assert.equal(
      h.reads.filter((path) => path === "users/owner/accounts/account-1").length,
      1,
      "the boundary comes off the account read the token write already needed",
    );
  });

  it("moves the count and the evidence in the same commit, or neither", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    seedTrade(h, "t1", "2026-09-21");
    h.writes.length = 0;

    await h.reviews.saveReview(
      "owner", "t1",
      { adherence: "yes", execution: "clean", factors: ["hesitation"], wentWell: null, differently: null, mindset: null },
      null,
    );
    const paths = h.writes.map((write) => write.path);
    assert.ok(paths.includes(`${REVIEWS}/t1`));
    assert.ok(paths.includes(`${RECORDS}/${started.id}`));
  });

  it("changes nothing but the counters on the Development", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const before = plain(h.store.get(`${RECORDS}/${started.id}`)!);

    await reviewed(h, "t1", "2026-09-21");

    const after = plain(h.store.get(`${RECORDS}/${started.id}`)!);
    for (const field of ["baseline", "measure", "scope", "startedAt", "title", "state", "revision"]) {
      assert.deepEqual(after[field], before[field], field);
    }
  });

  it("never lets one trader's review reach another's count", async () => {
    const h = harness();
    const mine = await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.put("users/stranger/developmentState/active", { developmentId: "theirs", claimedAt: START });
    h.put("users/stranger/development/theirs", plain(h.store.get(`${RECORDS}/${mine.id}`)!));

    await reviewed(h, "t1", "2026-09-21");
    assert.equal(counters(h, mine.id).reviewsSince, 1);
    assert.equal(
      (h.store.get("users/stranger/development/theirs")!.counters as { reviewsSince: number }).reviewsSince,
      0,
    );
  });
});

/* ────────────────────────────────────── a trade moving under its review ───── */

/** One closed short, flat the same day, so its trading day is unambiguous. */
function tradeOn(day: string, accountId = "account-1"): trades.TradeInput {
  return {
    accountId,
    market: "stocks",
    symbol: "ABC",
    instrument: { market: "stocks", settlementCurrency: "CAD" },
    executions: [
      { sequence: 0, side: "sell", quantity: "1", price: "11", at: `${day}T11:00:00Z`, feeMinor: 0, externalId: null, fingerprint: null },
      { sequence: 1, side: "buy", quantity: "1", price: "10", at: `${day}T12:00:00Z`, feeMinor: 0, externalId: null, fingerprint: null },
    ],
  };
}

async function tradeAndReview(h: ReturnType<typeof harness>, day: string, accountId = "account-1") {
  const id = await h.trades.createTrade("owner", tradeOn(day, accountId));
  await h.reviews.saveReview(
    "owner", id,
    { adherence: "yes", execution: "clean", factors: ["hesitation"], wentWell: null, differently: null, mindset: null },
    null,
  );
  return id;
}

describe("what a trade write does to the running count", () => {
  it("adds nothing when a trade is created, because there is nothing to count yet", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.reads.length = 0;

    await h.trades.createTrade("owner", tradeOn("2026-09-21"));
    assert.deepEqual(counters(h, started.id), plain(started.counters!));
    assert.equal(
      h.reads.filter((path) => path === CLAIM).length,
      0,
      "a new trade has no review, so nothing is asked about a Development",
    );
  });

  /*
   * The case the review path cannot see. A trade's trading day is derived from its
   * executions and reconciled on every read, so an edit moves it across the boundary
   * without the review being touched at all.
   */
  it("takes a trade off the count when an edit moves it before the boundary", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const id = await tradeAndReview(h, "2026-09-21");
    assert.equal(counters(h, started.id).reviewsSince, 1);

    const before = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, tradeOn("2026-09-15"), before.revision);

    assert.equal((await h.trades.getTrade("owner", id))!.tradingDay, "2026-09-15");
    assert.equal(counters(h, started.id).reviewsSince, 0);
    assert.equal(counters(h, started.id).hitsSince, 0);
  });

  it("puts it back on when an edit moves it after the boundary", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const id = await tradeAndReview(h, "2026-09-15");
    assert.equal(counters(h, started.id).reviewsSince, 0);

    const before = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, tradeOn("2026-09-22"), before.revision);

    assert.equal(counters(h, started.id).reviewsSince, 1);
    assert.equal(counters(h, started.id).hitsSince, 1);
  });

  it("takes a trade off the count when it is refiled out of scope", async () => {
    const h = harness();
    h.put("users/owner/accounts/account-2", { ...plain(account), id: "account-2" });
    const started = await h.development.startDevelopment(
      "owner", draft({ scope: { kind: "account", accountId: "account-1" } }), baseline(), START,
    );
    const id = await tradeAndReview(h, "2026-09-21");
    assert.equal(counters(h, started.id).reviewsSince, 1);

    const before = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, tradeOn("2026-09-21", "account-2"), before.revision);

    assert.equal(counters(h, started.id).reviewsSince, 0);
  });

  it("does not touch the count when an edit moves neither the day nor the account", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const id = await tradeAndReview(h, "2026-09-21");
    const before = counters(h, started.id);

    const read = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, { ...tradeOn("2026-09-21"), otherFeesMinor: 250 }, read.revision);

    assert.deepEqual(counters(h, started.id), before, "the sequence does not advance for nothing");
  });

  /* The review leaves with the trade, so what it contributed has to leave too. */
  it("takes what a deleted trade's review contributed off the count", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const id = await tradeAndReview(h, "2026-09-21");
    assert.equal(counters(h, started.id).reviewsSince, 1);

    await h.trades.deleteTrade("owner", id);

    assert.equal(h.store.has(`${REVIEWS}/${id}`), false, "the review went with the trade");
    assert.equal(counters(h, started.id).reviewsSince, 0);
    assert.equal(counters(h, started.id).hitsSince, 0);
  });

  it("changes nothing when the deleted trade was never reviewed", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const id = await h.trades.createTrade("owner", tradeOn("2026-09-21"));

    await h.trades.deleteTrade("owner", id);
    assert.deepEqual(counters(h, started.id), plain(started.counters!));
  });

  it("changes nothing when the deleted trade was dated before the boundary", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const id = await tradeAndReview(h, "2026-09-10");

    await h.trades.deleteTrade("owner", id);
    assert.deepEqual(counters(h, started.id), plain(started.counters!), "it never counted");
  });

  it("moves the trade, its day rollup and the count in one commit", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const id = await tradeAndReview(h, "2026-09-21");
    h.writes.length = 0;

    await h.trades.deleteTrade("owner", id);
    const paths = h.writes.map((write) => write.path);
    assert.ok(paths.includes(`users/owner/trades/${id}`));
    assert.ok(paths.includes(`${REVIEWS}/${id}`));
    assert.ok(paths.includes(`${RECORDS}/${started.id}`));
  });

  it("costs one read per trade edit when nothing is active", async () => {
    const h = harness();
    const id = await tradeAndReview(h, "2026-09-21");
    const before = (await h.trades.getTrade("owner", id))!;
    h.reads.length = 0;

    await h.trades.updateTrade("owner", id, { ...tradeOn("2026-09-21"), otherFeesMinor: 250 }, before.revision);
    assert.equal(h.reads.filter((path) => path === CLAIM).length, 1);
    assert.equal(h.reads.filter((path) => path.startsWith(`${RECORDS}/`)).length, 0);
    assert.equal(h.reads.filter((path) => path === `${REVIEWS}/${id}`).length, 0, "and never the review");
  });

  it("asks nothing of the review when the Development is unmeasured", async () => {
    const h = harness();
    await h.development.startDevelopment("owner", draft({ measure: null }), null, START);
    const id = await tradeAndReview(h, "2026-09-21");
    const before = (await h.trades.getTrade("owner", id))!;
    h.reads.length = 0;

    await h.trades.updateTrade("owner", id, tradeOn("2026-09-15"), before.revision);
    assert.equal(h.reads.filter((path) => path === `${REVIEWS}/${id}`).length, 0);
  });

  it("changes nothing but the counters on the Development", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const id = await tradeAndReview(h, "2026-09-21");
    const before = plain(h.store.get(`${RECORDS}/${started.id}`)!);

    await h.trades.deleteTrade("owner", id);

    const after = plain(h.store.get(`${RECORDS}/${started.id}`)!);
    for (const field of ["baseline", "measure", "scope", "startedAt", "title", "state", "revision"]) {
      assert.deepEqual(after[field], before[field], field);
    }
  });
});

/* ───────────────────────────────────────────────────── putting it right ───── */

describe("rebuilding a count that went wrong", () => {
  /** Breaks the aggregate the way only a bug could, so the recovery has something to do. */
  function corrupt(h: ReturnType<typeof harness>, id: string, over: Record<string, unknown>) {
    const held = h.store.get(`${RECORDS}/${id}`)!;
    h.put(`${RECORDS}/${id}`, {
      ...held,
      counters: { ...(held.counters as Record<string, unknown>), ...over },
    });
  }

  it("counts the window again from the reviews themselves", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await tradeAndReview(h, "2026-09-21");
    await tradeAndReview(h, "2026-09-22");
    await tradeAndReview(h, "2026-09-10");
    corrupt(h, started.id, { reviewsSince: 99, hitsSince: 99, stale: true });

    const counted = await h.development.rebuildDevelopmentCounters("owner", started.id);
    assert.deepEqual(plain(counted), { reviewsSince: 2, hitsSince: 2 });

    const after = counters(h, started.id);
    assert.equal(after.reviewsSince, 2, "the trade before the boundary is not in the window");
    assert.equal(after.stale, false, "the mark is cleared only by a recount");
    assert.equal(after.seq, 0);
    assert.notEqual(after.generation, started.counters!.generation, "a recount is not a continuation");
  });

  /*
   * The whole point of the sequence. A delta that landed while the scan was running may or
   * may not be in what was counted, so publishing over it would replace a known number
   * with an unknown one.
   */
  it("refuses to publish over a delta that landed while it was counting", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await tradeAndReview(h, "2026-09-21");

    /* Re-armed each time, so every attempt genuinely loses rather than the first one. */
    let seq = 500;
    const race = () => {
      corrupt(h, started.id, { seq: (seq += 1) });
      h.raceBeforeCommit(race);
    };
    h.raceBeforeCommit(race);

    await assert.rejects(
      h.development.rebuildDevelopmentCounters("owner", started.id),
      (error: Error) => error instanceof h.development.DevelopmentRebuildConflictError,
    );
  });

  it("succeeds on a retry once the writes stop", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await tradeAndReview(h, "2026-09-21");

    let raced = false;
    h.raceBeforeCommit(() => {
      raced = true;
      corrupt(h, started.id, { seq: 500 });
    });

    const counted = await h.development.rebuildDevelopmentCounters("owner", started.id);
    assert.equal(raced, true, "the first attempt really did lose");
    assert.deepEqual(plain(counted), { reviewsSince: 1, hitsSince: 1 });
    assert.equal(counters(h, started.id).seq, 0);
  });

  it("refuses to publish over a recount that got there first", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await tradeAndReview(h, "2026-09-21");

    let recount = 0;
    const race = () => {
      corrupt(h, started.id, { generation: `somebody-elses-recount-${(recount += 1)}` });
      h.raceBeforeCommit(race);
    };
    h.raceBeforeCommit(race);

    await assert.rejects(
      h.development.rebuildDevelopmentCounters("owner", started.id),
      (error: Error) => error instanceof h.development.DevelopmentRebuildConflictError,
    );
    assert.match(counters(h, started.id).generation, /^somebody-elses-recount-/);
  });

  /* The floor is the boundary, not the beginning of the trader's record. */
  it("never walks the history before the commitment", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    for (let n = 0; n < 30; n += 1) {
      seedTrade(h, `ancient-${n}`, "2026-02-04");
      seedReview(h, `ancient-${n}`);
    }
    await tradeAndReview(h, "2026-09-21");
    h.reads.length = 0;

    await h.development.rebuildDevelopmentCounters("owner", started.id);
    assert.equal(
      h.reads.some((path) => path.startsWith(`${REVIEWS}/ancient-`)),
      false,
      "nothing before the boundary is even fetched",
    );
  });

  it("pages through a window larger than one page", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    for (let n = 0; n < 620; n += 1) {
      const day = `2026-09-${String(21 + (n % 9)).padStart(2, "0")}`;
      seedTrade(h, `since-${String(n).padStart(4, "0")}`, day);
      seedReview(h, `since-${String(n).padStart(4, "0")}`, {
        factors: n % 4 === 0 ? ["hesitation"] : ["fomo"],
      });
    }

    const counted = await h.development.rebuildDevelopmentCounters("owner", started.id);
    assert.equal(counted.reviewsSince, 620, "the cursor really did move");
    assert.equal(counted.hitsSince, 155);
  });

  it("counts only the accounts the scope covers", async () => {
    const h = harness();
    h.put("users/owner/accounts/account-2", { ...plain(account), id: "account-2" });
    const started = await h.development.startDevelopment(
      "owner", draft({ scope: { kind: "account", accountId: "account-1" } }), baseline(), START,
    );
    await tradeAndReview(h, "2026-09-21", "account-1");
    await tradeAndReview(h, "2026-09-21", "account-2");

    assert.deepEqual(
      plain(await h.development.rebuildDevelopmentCounters("owner", started.id)),
      { reviewsSince: 1, hitsSince: 1 },
    );
  });

  it("never leaves the uid it was given", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await tradeAndReview(h, "2026-09-21");
    h.put("users/stranger/trades/x1", { accountId: "account-1", tradingDay: "2026-09-21" });
    h.put("users/stranger/reviews/x1", { adherence: "yes", execution: "clean", factors: ["hesitation"] });
    h.reads.length = 0;

    const counted = await h.development.rebuildDevelopmentCounters("owner", started.id);
    assert.equal(counted.reviewsSince, 1);
    for (const path of h.reads) assert.match(path, /^users\/owner\//);
  });

  it("has nothing to rebuild for a Development it does not measure", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft({ measure: null }), null, START);
    await assert.rejects(
      h.development.rebuildDevelopmentCounters("owner", started.id),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
  });

  it("says plainly when there is nothing there", async () => {
    const h = harness();
    await assert.rejects(
      h.development.rebuildDevelopmentCounters("owner", "never-existed"),
      (error: Error) => error instanceof h.development.DevelopmentMissingError,
    );
  });
});

describe("what a broken count is allowed to say", () => {
  /* A known-wrong aggregate is refused outright, not shown with a caveat beside it. */
  it("remarks on nothing at all until it has been rebuilt", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const held = h.store.get(`${RECORDS}/${started.id}`)!;
    h.put(`${RECORDS}/${started.id}`, {
      ...held,
      counters: { generation: "g", seq: 41, reviewsSince: 40, hitsSince: 4, stale: true },
    });

    const current = await h.development.readCurrentDevelopment("owner");
    assert.ok(current!.reading!.vetoes.includes("counters-stale"));
    assert.equal(current!.reading!.remarkable, false);

    await h.development.rebuildDevelopmentCounters("owner", started.id);
    const after = await h.development.readCurrentDevelopment("owner");
    assert.equal(after!.reading!.vetoes.includes("counters-stale"), false);
  });
});

/* ────────────────────────────────────────── what the audit went looking for ───── */

describe("what no write path may do to a Development", () => {
  /*
   * Every repository write, run against the same active record, with the four frozen
   * fields compared byte for byte afterwards. A guard removed anywhere upstream fails
   * here rather than in whichever one test happened to cover that path.
   */
  it("never moves the measure, the scope, the boundary or the baseline while active", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const frozen = () => {
      const held = plain(h.store.get(`${RECORDS}/${started.id}`)!);
      return {
        measure: held.measure, scope: held.scope,
        startedAt: held.startedAt, baseline: held.baseline,
      };
    };
    const atStart = frozen();

    const reviewed = await tradeAndReview(h, "2026-09-21");
    assert.deepEqual(frozen(), atStart, "a review create");

    await h.reviews.saveReview(
      "owner", reviewed,
      { adherence: "no", execution: "poor", factors: ["fomo"], wentWell: null, differently: null, mindset: null },
      1,
    );
    assert.deepEqual(frozen(), atStart, "a review edit");

    const read = (await h.trades.getTrade("owner", reviewed))!;
    await h.trades.updateTrade("owner", reviewed, tradeOn("2026-09-15"), read.revision);
    assert.deepEqual(frozen(), atStart, "a trade edit across the boundary");

    await h.trades.deleteTrade("owner", reviewed);
    assert.deepEqual(frozen(), atStart, "a trade delete, which removes the review with it");

    seedTrade(h, "imported", "2026-02-04");
    seedReview(h, "imported");
    assert.deepEqual(frozen(), atStart, "a historical import");

    await h.development.renameDevelopment("owner", started.id, "Reworded", 1);
    assert.deepEqual(frozen(), atStart, "a rename");

    await tradeAndReview(h, "2026-09-22");
    await h.development.rebuildDevelopmentCounters("owner", started.id);
    assert.deepEqual(frozen(), atStart, "a rebuild");

    const current = (await h.development.readCurrentDevelopment("owner"))!.development;
    await h.development.closeDevelopment("owner", started.id, {
      state: "completed", closingNote: "Done.", expectedRevision: current.revision,
    });
    assert.deepEqual(frozen(), atStart, "a close");
  });

  /*
   * The negative half of the same claim, and the one with teeth: rather than listing the
   * fields that must not move, this lists the fields each write is *allowed* to move and
   * fails on anything else. A future edit that started carrying a frozen field through a
   * write — the exact failure FROZEN_WHILE_ACTIVE exists to prevent — fails here even
   * though it would leave the comparison above unchanged in the cases it happens to cover.
   */
  it("touches only the fields each write is allowed to touch", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);

    const snapshot = () => plain(h.store.get(`${RECORDS}/${started.id}`)!);

    /*
     * `updatedAt` is left out of the comparison rather than expected: two writes in the
     * same millisecond produce the same stamp, which would make this fail on speed rather
     * than on behaviour. It is asserted separately, once, as a stamp that is written.
     */
    const changed = (before: Record<string, unknown>, after: Record<string, unknown>) =>
      [...new Set([...Object.keys(before), ...Object.keys(after)])]
        .filter((key) => key !== "updatedAt")
        .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
        .sort();

    let before = snapshot();
    await tradeAndReview(h, "2026-09-21");
    assert.deepEqual(changed(before, snapshot()), ["counters"], "a delta");
    assert.ok(typeof snapshot().updatedAt === "string");

    before = snapshot();
    await h.development.renameDevelopment("owner", started.id, "Reworded", 1);
    assert.deepEqual(changed(before, snapshot()), ["revision", "title"], "a rename");

    before = snapshot();
    await h.development.rebuildDevelopmentCounters("owner", started.id);
    assert.deepEqual(changed(before, snapshot()), ["counters"], "a rebuild");

    before = snapshot();
    await h.development.closeDevelopment("owner", started.id, {
      state: "completed", closingNote: "Done.", expectedRevision: 2,
    });
    assert.deepEqual(
      changed(before, snapshot()),
      ["closedAt", "closingNote", "revision", "state"],
      "a close",
    );
  });

  /* The trader's own words are theirs, and are the only thing an edit may reach. */
  it("lets the words change while everything they are checked against stays put", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);

    await h.development.renameDevelopment("owner", started.id, "Only the words", 1);

    const after = plain(h.store.get(`${RECORDS}/${started.id}`)!);
    assert.equal(after.title, "Only the words");
    assert.deepEqual(after.measure, { kind: "factor", factor: "hesitation" });
    assert.deepEqual(after.baseline, plain(baseline()));
    assert.equal(after.startedAt, START);
  });
});

describe("a Development that cannot end twice", () => {
  /* A closed record is finished evidence; recounting one would rewrite what they saw. */
  it("refuses to rebuild a record that has already ended", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await tradeAndReview(h, "2026-09-21");
    const current = (await h.development.readCurrentDevelopment("owner"))!.development;
    await h.development.closeDevelopment("owner", started.id, {
      state: "completed", expectedRevision: current.revision,
    });
    const closed = plain(h.store.get(`${RECORDS}/${started.id}`)!);

    await assert.rejects(
      h.development.rebuildDevelopmentCounters("owner", started.id),
      (error: Error) => error instanceof h.development.DevelopmentConflictError,
    );
    assert.deepEqual(plain(h.store.get(`${RECORDS}/${started.id}`)!), closed, "not one field moved");
  });

  /*
   * The race the seq check cannot catch: closing does not touch the counters, so a rebuild
   * that scanned an active record and published blind would rewrite a finished one.
   */
  it("refuses to publish onto a record closed while it was counting", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await tradeAndReview(h, "2026-09-21");

    h.raceBeforeCommit(() => {
      const held = h.store.get(`${RECORDS}/${started.id}`)!;
      h.put(`${RECORDS}/${started.id}`, { ...held, state: "retired", closedAt: START, revision: 3 });
    });

    await assert.rejects(
      h.development.rebuildDevelopmentCounters("owner", started.id),
      (error: Error) => error instanceof h.development.DevelopmentConflictError,
    );
    const after = counters(h, started.id);
    assert.equal(after.reviewsSince, 1, "the closed record kept the figures it was closed with");
    assert.equal(h.store.get(`${RECORDS}/${started.id}`)!.state, "retired");
  });
});

describe("a scope that could never count anything", () => {
  /*
   * Silently succeeding here would produce a Development that counts nothing for ever,
   * with no reason a trader could see. The moment of commitment is the last point at which
   * it is still a correctable mistake.
   */
  it("refuses an account scope naming an account the trader does not own", async () => {
    const h = harness();
    await assert.rejects(
      h.development.captureBaseline(
        "owner", draft({ scope: { kind: "account", accountId: "not-mine" } }), START,
      ),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
    await assert.rejects(
      h.development.declareDevelopment(
        "owner", draft({ scope: { kind: "account", accountId: "not-mine" } }), START,
      ),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
    assert.equal(h.store.has(CLAIM), false, "nothing was claimed on the way out");
  });

  it("refuses it for an unmeasured Development too", async () => {
    const h = harness();
    await assert.rejects(
      h.development.declareDevelopment(
        "owner", draft({ measure: null, scope: { kind: "account", accountId: "not-mine" } }), START,
      ),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
  });

  it("refuses an account whose boundary cannot be derived", async () => {
    const h = harness();
    h.put("users/owner/accounts/broken", { id: "broken", timezone: "Mars/Olympus", dayBoundaryMinutes: 0 });
    await assert.rejects(
      h.development.declareDevelopment(
        "owner", draft({ scope: { kind: "account", accountId: "broken" } }), START,
      ),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
  });

  it("reads nothing at all for an unmeasured trader-wide Development", async () => {
    const h = harness();
    seedHistory(h, 30);
    h.reads.length = 0;
    assert.equal(await h.development.captureBaseline("owner", draft({ measure: null }), START), null);
    assert.deepEqual(h.reads, []);
  });
});

describe("an unmeasured Development stays unmeasured", () => {
  it("is never given counters or a baseline by a review or a trade", async () => {
    const h = harness();
    const started = await h.development.declareDevelopment(
      "owner", draft({ title: "Execute my L Shape without hesitation", measure: null }), START,
    );

    const id = await tradeAndReview(h, "2026-09-21");
    await h.reviews.saveReview(
      "owner", id,
      { adherence: "no", execution: "poor", factors: ["fomo"], wentWell: null, differently: null, mindset: null },
      1,
    );
    const read = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, tradeOn("2026-09-15"), read.revision);
    await h.trades.deleteTrade("owner", id);

    const stored = plain(h.store.get(`${RECORDS}/${started.id}`)!);
    assert.equal(stored.counters, null, "no proxy is invented to produce a number");
    assert.equal(stored.baseline, null);
    assert.equal(stored.measure, null);
    assert.equal(stored.revision, 1, "none of that was an edit the trader made");
    assert.equal((await h.development.readCurrentDevelopment("owner"))!.reading, null);
  });

  it("can still be reworded and ended like any other", async () => {
    const h = harness();
    const started = await h.development.declareDevelopment("owner", draft({ measure: null }), START);

    await h.development.renameDevelopment("owner", started.id, "Said better", 1);
    await h.development.closeDevelopment("owner", started.id, {
      state: "retired", closingNote: "Not this month.", expectedRevision: 2,
    });

    const stored = plain(h.store.get(`${RECORDS}/${started.id}`)!);
    assert.equal(stored.title, "Said better");
    assert.equal(stored.state, "retired");
    assert.equal(stored.counters, null);
    assert.equal(h.store.has(CLAIM), false, "the slot is free again");
  });
});

describe("every measure, both directions, exactly reversed", () => {
  /*
   * The reverse-delta claim, checked as a round trip rather than as two separate sums: for
   * each measure, a change and then its exact undo must return the counters to where they
   * were. An off-by-one in either direction survives a one-way test and fails here.
   */
  const journeys: {
    measure: development.Measure;
    from: Partial<review.ReviewDraft>;
    to: Partial<review.ReviewDraft>;
  }[] = [
    { measure: { kind: "factor", factor: "hesitation" }, from: { factors: ["fomo"] }, to: { factors: ["hesitation", "fomo"] } },
    { measure: { kind: "adherence" }, from: { adherence: "no" }, to: { adherence: "yes" } },
    { measure: { kind: "execution" }, from: { execution: "poor" }, to: { execution: "clean" } },
  ];

  for (const journey of journeys) {
    it(`returns to where it started for ${journey.measure.kind}`, async () => {
      const h = harness();
      const started = await h.development.startDevelopment(
        "owner", draft({ measure: journey.measure }), baseline(), START,
      );
      const base = {
        adherence: "no" as const, execution: "poor" as const, factors: ["fomo"] as review.ReviewFactor[],
        wentWell: null, differently: null, mindset: null,
      };

      const id = await h.trades.createTrade("owner", tradeOn("2026-09-21"));
      await h.reviews.saveReview("owner", id, { ...base, ...journey.from }, null);
      const opening = counters(h, started.id);

      await h.reviews.saveReview("owner", id, { ...base, ...journey.to }, 1);
      const moved = counters(h, started.id);
      assert.equal(moved.hitsSince, 1, "the change registered");
      assert.equal(moved.reviewsSince, opening.reviewsSince, "and moved only the hit");

      await h.reviews.saveReview("owner", id, { ...base, ...journey.from }, 2);
      const back = counters(h, started.id);
      assert.equal(back.reviewsSince, opening.reviewsSince);
      assert.equal(back.hitsSince, opening.hitsSince, "the undo was exact");

      /* And the round trip through the trade path, which is a different delta caller. */
      await h.reviews.saveReview("owner", id, { ...base, ...journey.to }, 3);
      const read = (await h.trades.getTrade("owner", id))!;
      await h.trades.updateTrade("owner", id, tradeOn("2026-09-15"), read.revision);
      assert.deepEqual(
        { reviewsSince: counters(h, started.id).reviewsSince, hitsSince: counters(h, started.id).hitsSince },
        { reviewsSince: 0, hitsSince: 0 },
        "moving it before the boundary removed exactly what it had contributed",
      );

      const moved2 = (await h.trades.getTrade("owner", id))!;
      await h.trades.updateTrade("owner", id, tradeOn("2026-09-21"), moved2.revision);
      assert.equal(counters(h, started.id).reviewsSince, 1, "and moving it back restored it");
      assert.equal(counters(h, started.id).hitsSince, 1);
    });
  }
});

describe("two writes arriving at once", () => {
  /*
   * Two reviews landing on the same Development. The second transaction read the counters
   * before the first committed, so a blind write would lose one of them — Firestore aborts
   * and retries it instead, and the retry reads what the first one left.
   */
  it("loses neither delta when a second review lands mid-flight", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await tradeAndReview(h, "2026-09-21");
    assert.equal(counters(h, started.id).reviewsSince, 1);

    seedTrade(h, "racer", "2026-09-22");
    h.raceBeforeCommit(() => {
      const held = h.store.get(`${RECORDS}/${started.id}`)!;
      const now = held.counters as development.DevelopmentCounters;
      h.put(`${RECORDS}/${started.id}`, {
        ...held,
        counters: { ...now, seq: now.seq + 1, reviewsSince: now.reviewsSince + 1, hitsSince: now.hitsSince + 1 },
      });
    });

    await h.reviews.saveReview(
      "owner", "racer",
      { adherence: "yes", execution: "clean", factors: ["hesitation"], wentWell: null, differently: null, mindset: null },
      null,
    );

    const after = counters(h, started.id);
    assert.equal(after.reviewsSince, 3, "both the racer's review and this one are counted");
    assert.equal(after.hitsSince, 3);
    assert.equal(after.seq, 3, "and the sequence records three applications, not two");
  });

  /*
   * A mark, once made, outlives every ordinary write. Clearing it by succeeding would mean
   * the next save quietly restored a broken figure to full confidence.
   */
  it("keeps a broken count marked through further reviews and trades", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const held = h.store.get(`${RECORDS}/${started.id}`)!;
    h.put(`${RECORDS}/${started.id}`, {
      ...held,
      counters: { generation: "g", seq: 9, reviewsSince: 40, hitsSince: 4, stale: true },
    });

    const id = await tradeAndReview(h, "2026-09-21");
    assert.equal(counters(h, started.id).stale, true, "a review save did not clear it");
    assert.equal(
      (await h.development.readCurrentDevelopment("owner"))!.reading!.change,
      null,
      "and it still claims nothing",
    );

    const read = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, tradeOn("2026-09-15"), read.revision);
    assert.equal(counters(h, started.id).stale, true, "nor did a trade edit");

    await h.trades.deleteTrade("owner", id);
    assert.equal(counters(h, started.id).stale, true, "nor a trade delete");

    await h.development.rebuildDevelopmentCounters("owner", started.id);
    assert.equal(counters(h, started.id).stale, false, "only a recount clears it");
  });

  /* A refused delta must mark, not silently keep a number it knows is wrong. */
  it("marks rather than preserves a count a delta cannot be applied to", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const id = await tradeAndReview(h, "2026-09-21");

    // Only a bug could produce this: a hit with no review behind it to have come from.
    const held = h.store.get(`${RECORDS}/${started.id}`)!;
    h.put(`${RECORDS}/${started.id}`, {
      ...held,
      counters: { generation: "g", seq: 9, reviewsSince: 0, hitsSince: 0, stale: false },
    });

    await h.trades.deleteTrade("owner", id);

    const after = counters(h, started.id);
    assert.equal(after.stale, true, "the refusal was recorded");
    assert.deepEqual(
      { reviewsSince: after.reviewsSince, hitsSince: after.hitsSince },
      { reviewsSince: 0, hitsSince: 0 },
      "the figures are left as they were rather than driven negative",
    );
    assert.equal(after.seq, 10, "and a rebuild scanning now can tell something moved");
    assert.equal((await h.development.readCurrentDevelopment("owner"))!.reading!.remarkable, false);
  });
});

describe("a claim left pointing at something finished", () => {
  /*
   * Reachable, and the reason the write hook checks the state rather than trusting the
   * claim: a claim can outlive the record it names — close releases only a claim that
   * still names the record being closed — and a review saved in that window would
   * otherwise keep adding to counters on a record the trader has already ended.
   *
   * A closed Development is finished evidence. Nothing may move it, including a write that
   * arrived through a pointer that should have been cleared.
   */
  it("never lets a review or a trade move a Development that has ended", async () => {
    const h = harness();
    h.put(`${RECORDS}/finished`, {
      ...activeRecord(), state: "completed", closedAt: START, revision: 2,
    });
    h.put(CLAIM, { developmentId: "finished", claimedAt: START });
    const closed = plain(h.store.get(`${RECORDS}/finished`)!);

    const id = await tradeAndReview(h, "2026-09-21");
    assert.deepEqual(plain(h.store.get(`${RECORDS}/finished`)!), closed, "a review save");

    await h.reviews.saveReview(
      "owner", id,
      { adherence: "no", execution: "poor", factors: ["fomo"], wentWell: null, differently: null, mindset: null },
      1,
    );
    assert.deepEqual(plain(h.store.get(`${RECORDS}/finished`)!), closed, "a review edit");

    const read = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, tradeOn("2026-09-15"), read.revision);
    assert.deepEqual(plain(h.store.get(`${RECORDS}/finished`)!), closed, "a trade edit");

    await h.trades.deleteTrade("owner", id);
    assert.deepEqual(plain(h.store.get(`${RECORDS}/finished`)!), closed, "a trade delete");

    assert.equal(await h.development.readCurrentDevelopment("owner"), null, "and nothing is active");
  });

  it("never lets a review or a trade move a Development that is not there", async () => {
    const h = harness({ [CLAIM]: { developmentId: "vanished", claimedAt: START } });

    const id = await tradeAndReview(h, "2026-09-21");
    await h.trades.deleteTrade("owner", id);

    assert.equal(h.store.has(`${RECORDS}/vanished`), false, "no record is conjured to hold a count");
  });
});

describe("nothing after the first write may even name a frozen field", () => {
  /*
   * The general form of the claim, swept across every path at once rather than asserted
   * path by path. A Development's frozen fields are written exactly once, by the create
   * that starts it; after that no write may so much as mention them, whatever it is doing
   * or however faithfully it would have copied them.
   *
   * This is what makes the guarantee structural. A future edit that started carrying a
   * frozen field through any write — even one that happened to carry it unchanged — fails
   * here, before it has a chance to carry it changed.
   */
  it("holds across a review, a trade, a rename, a rebuild and a close", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);

    const id = await tradeAndReview(h, "2026-09-21");
    await h.reviews.saveReview(
      "owner", id,
      { adherence: "no", execution: "poor", factors: ["fomo"], wentWell: null, differently: null, mindset: null },
      1,
    );
    const read = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, tradeOn("2026-09-22"), read.revision);
    await h.development.renameDevelopment("owner", started.id, "Reworded", 1);
    await h.development.rebuildDevelopmentCounters("owner", started.id);
    await h.trades.deleteTrade("owner", id);
    const current = (await h.development.readCurrentDevelopment("owner"))!.development;
    await h.development.closeDevelopment("owner", started.id, {
      state: "completed", closingNote: "Done.", expectedRevision: current.revision,
    });

    const afterTheFirst = h.writes.filter(
      (write) => write.path.startsWith(`${RECORDS}/`) && write.kind !== "create",
    );
    assert.ok(afterTheFirst.length >= 6, "the sweep actually covered every path");

    for (const write of afterTheFirst) {
      for (const frozen of development.FROZEN_WHILE_ACTIVE) {
        assert.equal(
          frozen in (write.payload ?? {}),
          false,
          `${write.kind} named ${frozen}`,
        );
      }
    }

    /* And the record still holds what it was started with. */
    const stored = plain(h.store.get(`${RECORDS}/${started.id}`)!);
    assert.deepEqual(stored.baseline, plain(baseline()));
    assert.deepEqual(stored.measure, { kind: "factor", factor: "hesitation" });
    assert.deepEqual(stored.scope, { kind: "all" });
    assert.equal(stored.startedAt, START);
  });
});

describe("the last thing a trader finished", () => {
  /*
   * Deliberately one record, not a history. Closing frees the claim, so without this the
   * Development somebody has just spent six weeks on disappears at the moment they complete
   * it — which is the wrong lesson to teach about finishing something.
   */
  it("returns the most recently ended, not the oldest and not a list", async () => {
    const h = harness({
      [`${RECORDS}/first`]: {
        ...activeRecord({ title: "First" }), state: "completed",
        closedAt: "2026-05-01T09:00:00.000Z", revision: 2,
      },
      [`${RECORDS}/second`]: {
        ...activeRecord({ title: "Second" }), state: "retired",
        closedAt: "2026-09-01T09:00:00.000Z", revision: 2,
      },
      [`${RECORDS}/middle`]: {
        ...activeRecord({ title: "Middle" }), state: "completed",
        closedAt: "2026-07-01T09:00:00.000Z", revision: 2,
      },
    });

    const ended = await h.development.readRecentlyEnded("owner");
    assert.equal(ended!.title, "Second");
    assert.equal(ended!.state, "retired");
  });

  /*
   * Firestore orders null before every other value, so descending on closedAt puts the
   * active record last. The state is checked on the way out rather than in the query, which
   * is what lets this run on one automatic index instead of a composite one.
   */
  it("returns nothing when the only Development is still running", async () => {
    const h = harness();
    await h.development.startDevelopment("owner", draft(), baseline(), START);
    assert.equal(await h.development.readRecentlyEnded("owner"), null);
  });

  it("returns nothing when the trader has never started anything", async () => {
    const h = harness();
    assert.equal(await h.development.readRecentlyEnded("owner"), null);
  });

  it("finds the ended one even while something else is running", async () => {
    const h = harness({
      [`${RECORDS}/done`]: {
        ...activeRecord({ title: "Done" }), state: "completed",
        closedAt: "2026-05-01T09:00:00.000Z", revision: 2,
      },
    });
    await h.development.startDevelopment("owner", draft({ title: "Running" }), baseline(), START);

    const ended = await h.development.readRecentlyEnded("owner");
    assert.equal(ended!.title, "Done", "the active record sorts last and is refused anyway");
  });

  it("costs one read", async () => {
    const h = harness({
      [`${RECORDS}/done`]: {
        ...activeRecord(), state: "completed", closedAt: "2026-05-01T09:00:00.000Z", revision: 2,
      },
    });
    h.reads.length = 0;
    await h.development.readRecentlyEnded("owner");
    assert.equal(h.reads.length, 1);
  });

  it("never leaves the uid it was given", async () => {
    const h = harness({
      "users/stranger/development/theirs": {
        ...activeRecord({ title: "Not mine" }), state: "completed",
        closedAt: "2027-01-01T09:00:00.000Z", revision: 2,
      },
    });
    assert.equal(await h.development.readRecentlyEnded("owner"), null);
  });

  /* A trader's own record handed back wrong is worse than not handed back. */
  it("refuses a record it cannot read whole", async () => {
    const h = harness({
      [`${RECORDS}/broken`]: {
        ...activeRecord(), state: "completed", closedAt: "2026-05-01T09:00:00.000Z",
        revision: 2, measure: { kind: "pnl" },
      },
    });
    await assert.rejects(
      h.development.readRecentlyEnded("owner"),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
  });

  it("finds what a trader has just ended through the ordinary path", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await h.development.closeDevelopment("owner", started.id, {
      state: "completed", closingNote: "Held it for six weeks.", expectedRevision: 1,
    });

    const ended = await h.development.readRecentlyEnded("owner");
    assert.equal(ended!.id, started.id);
    assert.equal(ended!.closingNote, "Held it for six weeks.");
    assert.equal(await h.development.readCurrentDevelopment("owner"), null, "and the slot is free");
  });
});

/* ────────────────────────────────────────────── living with one, end to end ───── */

describe("what a trader actually sees as they live with a Development", () => {
  /** The screen, as the route would build it: real writes, real reading, real words. */
  function screen(h: ReturnType<typeof harness>, id: string, accountName: string | null = null) {
    const stored = plain(h.store.get(`${RECORDS}/${id}`)!) as unknown as development.Development;
    const record = { ...stored, id };
    return activeView(record, development.readDevelopment(record), accountName);
  }

  const say = (value: unknown) => JSON.stringify(value);

  /*
   * The journey in §30, walked through the real repository rather than described. Every
   * transition below is a write a trader could actually make, and the assertion is on the
   * sentence the page would show them afterwards.
   */
  it("moves from waiting, to an answer, to a finished record", async () => {
    const h = harness();
    seedHistory(h, 30);
    const started = await h.development.declareDevelopment("owner", draft(), START);

    /* Just started: the before is frozen and drawn, the since side is a countable wait. */
    const fresh = screen(h, started.id);
    assert.equal(fresh.standing.kind, "waiting");
    assert.equal(fresh.boundary.before!.figure, "50%", "the frozen half is there from the first second");
    assert.match(say(fresh.standing), /"have":0/);

    /*
     * Twenty reviews since, every one of them naming the thing they are working on — so the
     * rate went the opposite way to their intent. The page reports the movement and restates
     * what they said they were working toward. It does not call them worse, because that
     * would be a verdict and this product does not pass them.
     */
    for (let n = 0; n < 20; n += 1) {
      await tradeAndReview(h, "2026-09-21", "account-1");
    }
    const answered = screen(h, started.id);
    assert.equal(answered.standing.kind, "moved");
    assert.match(say(answered.standing), /You noted Hesitation on 50% of the 30 reviews before/);
    assert.match(say(answered.standing), /working toward less of it/);

    /* And ended: the record stays, the slot frees, the page returns to its argument. */
    const current = (await h.development.readCurrentDevelopment("owner"))!.development;
    await h.development.closeDevelopment("owner", started.id, {
      state: "completed", closingNote: "Held it.", expectedRevision: current.revision,
    });

    assert.equal(await h.development.readCurrentDevelopment("owner"), null);
    const ended = endedView((await h.development.readRecentlyEnded("owner"))!)!;
    assert.equal(ended.ending, "Completed");
    assert.equal(ended.note, "Held it.");
    assert.doesNotMatch(say(ended), /50%|%/, "a finished record carries no figures");
  });

  /*
   * §30.6 — the invariant a trader would never think to test, shown as a screen. A review
   * written today about a trade dated before the boundary must not move a single word.
   */
  it("does not move one word when history is imported after the fact", async () => {
    const h = harness();
    seedHistory(h, 30);
    const started = await h.development.declareDevelopment("owner", draft(), START);
    const before = say(screen(h, started.id));

    await tradeAndReview(h, "2026-02-04");
    await tradeAndReview(h, "2026-01-15");

    assert.equal(say(screen(h, started.id)), before, "the page is identical");
  });

  /* §30.7 — a trade's day is derived, so an edit can carry its review across the line. */
  it("follows a trade edited across the day it started", async () => {
    const h = harness();
    seedHistory(h, 30);
    const started = await h.development.declareDevelopment("owner", draft(), START);

    const id = await tradeAndReview(h, "2026-09-21");
    assert.match(say(screen(h, started.id).standing), /"have":1/);

    const read = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, tradeOn("2026-09-15"), read.revision);
    assert.match(say(screen(h, started.id).standing), /"have":0/, "it went back before the line");

    const moved = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, tradeOn("2026-09-22"), moved.revision);
    assert.match(say(screen(h, started.id).standing), /"have":1/, "and came back");
  });

  /* §30.8 — the review leaves with the trade, so the count it fed leaves too. */
  it("falls when a reviewed trade is deleted", async () => {
    const h = harness();
    seedHistory(h, 30);
    const started = await h.development.declareDevelopment("owner", draft(), START);

    const id = await tradeAndReview(h, "2026-09-21");
    await h.trades.deleteTrade("owner", id);
    assert.match(say(screen(h, started.id).standing), /"have":0/);
  });

  /* §30.9 — the words improve; nothing they are checked against moves. */
  it("keeps the before, the measure and the day when the words are reworded", async () => {
    const h = harness();
    seedHistory(h, 30);
    const started = await h.development.declareDevelopment("owner", draft(), START);
    const before = screen(h, started.id);

    await h.development.renameDevelopment("owner", started.id, "Wait for the reclaim", 1);
    const after = screen(h, started.id);

    assert.equal(after.header.title, "Wait for the reclaim");
    assert.equal(after.header.startedOn, before.header.startedOn);
    assert.equal(after.header.measure, before.header.measure);
    assert.deepEqual(after.boundary.before, before.boundary.before);
  });

  /* §30.10 — a restricted Development ignores every other account, and says where it is. */
  it("counts only the account it is restricted to, and names it", async () => {
    const h = harness();
    h.put("users/owner/accounts/account-2", { ...plain(account), id: "account-2", name: "Evaluation" });
    seedHistory(h, 30);

    const started = await h.development.declareDevelopment(
      "owner", draft({ scope: { kind: "account", accountId: "account-1" } }), START,
    );

    await tradeAndReview(h, "2026-09-21", "account-2");
    assert.match(say(screen(h, started.id, "Cash").standing), /"have":0/, "another account does not count");

    await tradeAndReview(h, "2026-09-21", "account-1");
    assert.match(say(screen(h, started.id, "Cash").standing), /"have":1/);
    assert.equal(screen(h, started.id, "Cash").header.scope, "in Cash");
  });

  /* §30.11 — no money reaches any of it, whatever the trader records. */
  it("shows no money at any point in the journey", async () => {
    const h = harness();
    seedHistory(h, 30);
    const started = await h.development.declareDevelopment("owner", draft(), START);
    for (let n = 0; n < 22; n += 1) await tradeAndReview(h, "2026-09-21");

    assert.doesNotMatch(say(screen(h, started.id)), /\$|pnl|currency|CAD|profit|win rate/i);
  });

  /* An unmeasured Development lives the same life and is never quietly given a figure. */
  it("holds an unmeasured Development through everything without inventing one", async () => {
    const h = harness();
    seedHistory(h, 30);
    const started = await h.development.declareDevelopment(
      "owner", draft({ title: "Execute my L Shape without hesitation", measure: null }), START,
    );

    for (let n = 0; n < 25; n += 1) await tradeAndReview(h, "2026-09-21");

    const shown = screen(h, started.id);
    assert.equal(shown.standing.kind, "unmeasured");
    assert.deepEqual(shown.boundary, { before: null, since: null });
    assert.doesNotMatch(say(shown), /\d+%/, "twenty-five reviews later, still no number");
    assert.match(say(shown.standing), /yours to judge/i);
  });

  /* And Home says the same thing, one line shorter. */
  it("says the same on Home as on the page, without duplicating it", async () => {
    const h = harness();
    seedHistory(h, 30);
    const started = await h.development.declareDevelopment("owner", draft(), START);

    const waiting = plain(h.store.get(`${RECORDS}/${started.id}`)!) as unknown as development.Development;
    assert.equal(
      panelView({ ...waiting, id: started.id }, development.readDevelopment(waiting)).kind,
      "active",
    );

    for (let n = 0; n < 20; n += 1) await tradeAndReview(h, "2026-09-21");
    const answered = plain(h.store.get(`${RECORDS}/${started.id}`)!) as unknown as development.Development;
    const panel = panelView({ ...answered, id: started.id }, development.readDevelopment(answered));

    assert.equal(panel.kind, "active");
    if (panel.kind !== "active") return;
    assert.equal(panel.title, "Stop hesitating on qualified setups");
    assert.match(panel.line, /50% of 30 reviews before/);
  });
});

describe("a record written by a build that came later", () => {
  /*
   * The failure this exists to prevent, and it happened: a Development written with an
   * origin a deployed build did not recognise took the whole page down, because the strict
   * reader refused it and Home renders on the server.
   *
   * Origin is the one field a future build is expected to widen. An unknown kind is read as
   * `declared` — the record is still theirs, still measured, still comparable, and only the
   * account of how it began is lost. Losing that is survivable; losing the page is not.
   */
  it("reads an origin it does not recognise rather than refusing the record", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.put(`${RECORDS}/${started.id}`, {
      ...h.store.get(`${RECORDS}/${started.id}`)!,
      origin: { kind: "a-kind-from-2027", evidence: { anything: true } },
    });

    const current = await h.development.readCurrentDevelopment("owner");
    assert.ok(current, "the page still renders");
    assert.deepEqual(plain(current!.development.origin), { kind: "declared" });
    assert.deepEqual(plain(current!.development.baseline), plain(baseline()), "and nothing else moved");
  });

  it("keeps a proposed origin whole when it can be read", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    const evidence = {
      measureKey: "factor:impatience", originAccountId: "account-1",
      observations: 12, occurrences: 6, tradingDays: 12, weeks: 12, occurrenceWeeks: 6,
      oldestTradingDay: "2026-06-29", newestTradingDay: "2026-09-14",
      truncated: false, proposedAt: START, acceptedAt: START, policyVersion: 1,
    };
    h.put(`${RECORDS}/${started.id}`, {
      ...h.store.get(`${RECORDS}/${started.id}`)!,
      origin: { kind: "proposed", evidence },
    });

    const current = await h.development.readCurrentDevelopment("owner");
    assert.equal(current!.development.origin.kind, "proposed");
    assert.deepEqual(
      plain(current!.development.origin).evidence,
      evidence,
      "the justification is returned exactly as it was frozen",
    );
  });

  /*
   * The tolerance runs one way. A half-read justification is worse than none: it would put
   * counts on screen that nothing produced.
   */
  it("still refuses a proposed origin whose evidence cannot be read", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.put(`${RECORDS}/${started.id}`, {
      ...h.store.get(`${RECORDS}/${started.id}`)!,
      origin: { kind: "proposed", evidence: { measureKey: "factor:impatience" } },
    });

    await assert.rejects(
      h.development.getDevelopment("owner", started.id),
      (error: Error) => error instanceof h.development.MalformedDevelopmentError,
    );
  });

  it("does not let an unknown origin stop a review being saved", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    h.put(`${RECORDS}/${started.id}`, {
      ...h.store.get(`${RECORDS}/${started.id}`)!,
      origin: { kind: "something-newer" },
    });

    await reviewed(h, "t1", "2026-09-21");
    assert.ok(h.store.has(`${REVIEWS}/t1`));
    assert.equal(counters(h, started.id).reviewsSince, 1, "and the count still follows it");
  });
});

/* ──────────────────────────────────────────────────────────────── no money ───── */

describe("no money reaches Development storage", () => {
  it("writes no financial field, and reads no account balance", async () => {
    const h = harness();
    const started = await h.development.startDevelopment("owner", draft(), baseline(), START);
    await h.development.closeDevelopment("owner", started.id, { state: "completed", expectedRevision: 1 });

    for (const write of h.writes) {
      assert.doesNotMatch(JSON.stringify(write.data ?? {}), /pnl|currency|Minor|balance/i, write.path);
    }
  });
});
