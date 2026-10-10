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
 * Phase 3B — the Trade ↔ Playbook relationship, exercised through the real repositories
 * with only the Admin SDK boundary replaced. No credentials and no live database.
 *
 * What is actually under test here is not a field. It is the claim that a trade taken in
 * January still points at January's definition after the playbook has been rewritten in
 * March — which is a claim about transactions, about what an edit carries forward, and
 * about what is written beside what.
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
    store, put, reads, writes, queries, errors,
    raceBeforeCommit(callback: () => void) {
      beforeCommit = callback;
    },
  };
}

const SETUP = "users/owner/setups/setup-1";

describe("reported financial provenance survives non-economic edits", () => {
  it("preserves numeric equivalence but invalidates changed prices and quantities", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, reportedNetPnlMinor: 105, sourcePrecision: { pricesAreExact: false, priceScale: 0 } });
    let before = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, { ...input, reportedNetPnlMinor: 105, executions: input.executions.map(e => ({ ...e, quantity: "1.0", price: `${e.price}.0` })) }, before.revision);
    before = (await h.trades.getTrade("owner", id))!;
    assert.equal(before.netPnlMinor, 105);
    await h.trades.updateTrade("owner", id, { ...input, reportedNetPnlMinor: 105, executions: input.executions.map(e => ({ ...e, quantity: "2" })) }, before.revision);
    const after = (await h.trades.getTrade("owner", id))!;
    assert.equal(after.netPnlMinor, 200);
    assert.equal(after.pnlSource, "derived");
  });
  it("preserves adopted net, old numeric fees, and read validation after a note edit", async () => {
    const h = harness();
    const imported = { ...input, reportedNetPnlMinor: 105, sourcePrecision: { pricesAreExact: false, priceScale: 0 } };
    const id = await h.trades.createTrade("owner", imported);
    const before = await h.trades.getTrade("owner", id);
    assert.equal(before!.netPnlMinor, 105);
    assert.equal(before!.pnlSource, "reported");
    await h.trades.updateTrade("owner", id, { ...input, reportedNetPnlMinor: 105, journal: { notes: "Only a note" } }, before!.revision);
    const after = await h.trades.getTrade("owner", id);
    assert.equal(after!.netPnlMinor, before!.netPnlMinor);
    assert.equal(after!.pnlSource, "reported");
    assert.equal(after!.pnlBoundMinor, before!.pnlBoundMinor);
    assert.deepEqual(after!.executions, before!.executions);
    assert.equal(after!.tradingDay, before!.tradingDay);
  });
  it("does not preserve a broker result after an economic change", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, reportedNetPnlMinor: 105, sourcePrecision: { pricesAreExact: false, priceScale: 0 } });
    const before = await h.trades.getTrade("owner", id);
    await h.trades.updateTrade("owner", id, { ...input, otherFeesMinor: 20, reportedNetPnlMinor: 105 }, before!.revision);
    const after = await h.trades.getTrade("owner", id);
    assert.equal(after!.netPnlMinor, 80);
    assert.equal(after!.pnlSource, "derived");
  });
});

/* ─────────────────────────────────────────────────────────────── creating ───── */

describe("filing a trade under a setup", () => {
  it("records the setup and the revision that was in force", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });

    const stored = h.store.get(`users/owner/trades/${id}`)!;
    assert.deepEqual(stored.setup, {
      setupId: "setup-1",
      revision: 3,
      associatedAt: (stored as { createdAt: string }).createdAt,
    });
  });

  it("freezes that revision's definition in the same commit as the trade", async () => {
    const h = harness();
    await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });

    const frozen = h.store.get(`${SETUP}/revisions/3`);
    assert.ok(frozen, "the revision's definition must be written, not merely named");
    assert.equal(frozen.revision, 3);
    assert.equal(frozen.name, "Main Pattern");
    assert.deepEqual(frozen.rules, rules("Wait for failed reclaim"));

    // One transaction, so there is no window in which the link exists without its words.
    const paths = h.writes.map((write) => write.path);
    assert.ok(paths.some((path) => path.includes("/trades/")));
    assert.ok(paths.includes(`${SETUP}/revisions/3`));
  });

  it("never rewrites or re-dates a revision frozen by an earlier Trade", async () => {
    const h = harness();
    await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    const first = structuredClone(h.store.get(`${SETUP}/revisions/3`)!);

    await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });

    assert.deepEqual(h.store.get(`${SETUP}/revisions/3`), first);
    assert.equal(
      h.writes.filter((write) => write.path === `${SETUP}/revisions/3`).length,
      1,
      "a shared historical revision is created once and then immutable",
    );
  });

  it("fails closed if an existing frozen revision disagrees with the setup", async () => {
    const h = harness({
      [`${SETUP}/revisions/3`]: {
        setupId: "setup-1",
        revision: 3,
        name: "Corrupted name",
        market: "stocks",
        direction: "short",
        description: null,
        rules: rules("Wait for failed reclaim"),
        capturedAt: "2026-01-02T10:00:00.000Z",
      },
    });

    await assert.rejects(
      h.trades.createTrade("owner", { ...input, setupId: "setup-1" }),
      /historical revision is unreadable/,
    );
    assert.equal(
      [...h.store.keys()].some((key) => key.startsWith("users/owner/trades/")),
      false,
    );
  });

  it("creates a trade with no setup at all", async () => {
    const h = harness();
    for (const setupId of [undefined, null, ""]) {
      const id = await h.trades.createTrade("owner", { ...input, setupId });
      assert.equal(h.store.get(`users/owner/trades/${id}`)!.setup, null, String(setupId));
    }
    assert.equal(
      h.writes.some((write) => write.path.includes("/revisions/")),
      false,
      "an unfiled trade must not freeze anything",
    );
  });

  it("is still idempotent on a retried create", async () => {
    const h = harness();
    // A real attempt id, because the repository is the real one and checks its shape.
    const attempt = crypto.randomUUID();
    const first = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" }, attempt);
    const again = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" }, attempt);

    assert.equal(first, again);
    assert.equal(
      [...h.store.keys()].filter((key) => key.startsWith("users/owner/trades/")).length,
      1,
      "a retry must not mint a second trade",
    );
  });
});

/* ─────────────────────────────────────────────────────────────── ownership ───── */

describe("who may be filed under what", () => {
  const refused = async (setupId: string, expected: RegExp) => {
    const h = harness();
    await assert.rejects(
      () => h.trades.createTrade("owner", { ...input, setupId }),
      (error: Error) => {
        assert.equal(error.constructor.name, "TradeSetupError", error.constructor.name);
        assert.match(error.message, expected);
        return true;
      },
    );
    assert.equal(
      [...h.store.keys()].some((key) => key.startsWith("users/owner/trades/")),
      false,
      "a refused setup must not leave a trade behind",
    );
  };

  it("refuses another trader's setup, by path rather than by permission check", async () => {
    // setup-9 exists — under users/stranger. Beneath this uid it simply is not there.
    await refused("setup-9", /could not be found/);
  });

  it("refuses a setup that does not exist", () => refused("setup-nope", /could not be found/));

  it("refuses a malformed setup id", async () => {
    for (const bad of ["../setups/setup-1", "setup 1", "a".repeat(65), "setup/1"]) {
      await refused(bad, /could not be found/);
    }
  });

  it("refuses a new association to an archived setup", async () => {
    const h = harness({ [SETUP]: setupDoc({ status: "archived", archivedAt: "2026-02-01T10:00:00Z" }) });
    await assert.rejects(
      () => h.trades.createTrade("owner", { ...input, setupId: "setup-1" }),
      /archived/,
    );
  });

  it("enforces market and direction compatibility on the server", async () => {
    for (const incompatible of [
      setupDoc({ market: "forex" }),
      setupDoc({ direction: "long" }),
    ]) {
      const h = harness({ [SETUP]: incompatible });
      await assert.rejects(
        h.trades.createTrade("owner", { ...input, setupId: "setup-1" }),
        /does not match this trade's market and direction/,
      );
    }

    const both = harness({ [SETUP]: setupDoc({ direction: "both" }) });
    await assert.doesNotReject(
      both.trades.createTrade("owner", { ...input, setupId: "setup-1" }),
    );
  });
});

/* ──────────────────────────────────────────────────────── historical truth ───── */

describe("what a later playbook edit does to an older trade", () => {
  /** January's trade, filed under revision 3. */
  async function january() {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    // March: the trader rewrites the entry rule. Same setup, one higher revision.
    h.put(SETUP, setupDoc({ revision: 4, rules: rules("Wait for failed reclaim + lower high") }));
    return { h, id };
  }

  it("leaves the trade pointing at the revision it was taken against", async () => {
    const { h, id } = await january();
    const trade = await h.trades.getTrade("owner", id);
    assert.deepEqual(
      { setupId: trade!.setup!.setupId, revision: trade!.setup!.revision },
      { setupId: "setup-1", revision: 3 },
    );
  });

  it("keeps January's words readable after March has overwritten them", async () => {
    const { h } = await january();

    const frozen = await h.setups.getSetupRevision("owner", "setup-1", 3);
    assert.equal(frozen!.rules.entry[0].text, "Wait for failed reclaim");

    // And the setup itself has genuinely moved on — the two are not the same record.
    const current = await h.setups.getSetup("owner", "setup-1");
    assert.equal(current!.rules.entry[0].text, "Wait for failed reclaim + lower high");
    assert.equal(current!.revision, 4);
  });

  it("does not re-date the association when the trade is edited for other reasons", async () => {
    const { h, id } = await january();
    const before = (await h.trades.getTrade("owner", id))!;

    // A correction, months later, with the same setup still selected.
    await h.trades.updateTrade(
      "owner", id,
      { ...input, setupId: "setup-1", otherFeesMinor: 250 },
      before.revision,
    );

    const after = (await h.trades.getTrade("owner", id))!;
    assert.equal(after.otherFeesMinor, 250, "the edit must still apply");
    assert.deepEqual(after.setup, before.setup, "the association must not have moved");
    assert.equal(
      h.store.has(`${SETUP}/revisions/4`),
      false,
      "an unchanged association must not freeze the current revision",
    );
  });

  it("refuses an edit when the revision named by the existing link is missing", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    h.put(`${SETUP}/revisions/3`);
    const before = (await h.trades.getTrade("owner", id))!;

    await assert.rejects(
      h.trades.updateTrade(
        "owner",
        id,
        { ...input, setupId: "setup-1", otherFeesMinor: 1 },
        before.revision,
      ),
      /historical revision is missing/,
    );
    assert.equal((await h.trades.getTrade("owner", id))!.otherFeesMinor, 0);
  });

  it("refuses to keep a setup when an edit makes the Trade incompatible", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    const before = (await h.trades.getTrade("owner", id))!;
    const longInput = {
      ...input,
      setupId: "setup-1",
      executions: [
        { ...input.executions[0], side: "buy" as const },
        { ...input.executions[1], side: "sell" as const },
      ],
    };

    await assert.rejects(
      h.trades.updateTrade("owner", id, longInput, before.revision),
      /does not match this trade's market and direction/,
    );
    assert.deepEqual((await h.trades.getTrade("owner", id))!.setup, before.setup);
  });

  it("records the new revision when the trade is moved to a different setup", async () => {
    const { h, id } = await january();
    h.put("users/owner/setups/setup-2", setupDoc({ revision: 7, name: "First Green Day" }));

    const before = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, { ...input, setupId: "setup-2" }, before.revision);

    const after = (await h.trades.getTrade("owner", id))!;
    assert.equal(after.setup!.setupId, "setup-2");
    assert.equal(after.setup!.revision, 7);
    assert.equal(
      after.setup!.associatedAt,
      after.updatedAt,
      "the new link records the update that made the reassignment",
    );

    // The new setup's definition is frozen; the old one's is left exactly where it was.
    assert.ok(h.store.has("users/owner/setups/setup-2/revisions/7"));
    assert.ok(h.store.has(`${SETUP}/revisions/3`), "history is not tidied up behind a change");
  });

  it("lets a trade be moved back to no setup at all", async () => {
    const { h, id } = await january();
    const before = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, { ...input, setupId: "" }, before.revision);
    assert.equal((await h.trades.getTrade("owner", id))!.setup, null);
  });

  it("refuses to move a trade onto another trader's setup", async () => {
    const { h, id } = await january();
    const before = (await h.trades.getTrade("owner", id))!;

    await assert.rejects(
      () => h.trades.updateTrade("owner", id, { ...input, setupId: "setup-9" }, before.revision),
      /could not be found/,
    );
    assert.deepEqual(
      (await h.trades.getTrade("owner", id))!.setup,
      before.setup,
      "a refused change must leave the old association intact",
    );
  });

  it("still refuses a stale edit, setup or no setup", async () => {
    const { h, id } = await january();
    await assert.rejects(
      () => h.trades.updateTrade("owner", id, { ...input, setupId: "setup-1" }, 99),
      /changed since it was read/,
    );
  });
});

/* ──────────────────────────────────────────────────────────────── archive ───── */

describe("archiving a setup", () => {
  it("leaves every trade filed under it exactly where it was", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    const before = (await h.trades.getTrade("owner", id))!;

    await h.setups.setSetupStatus("owner", "setup-1", "archived");

    const after = (await h.trades.getTrade("owner", id))!;
    assert.deepEqual(after.setup, before.setup);
    assert.ok(h.store.has(`users/owner/trades/${id}`), "archiving deletes no trade");
  });

  it("keeps an archived setup assignable to the trade that already uses it", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    await h.setups.setSetupStatus("owner", "setup-1", "archived");

    const before = (await h.trades.getTrade("owner", id))!;
    await h.trades.updateTrade("owner", id, { ...input, setupId: "setup-1", otherFeesMinor: 5 }, before.revision);

    const after = (await h.trades.getTrade("owner", id))!;
    assert.deepEqual(after.setup, before.setup, "saving an old trade must not unfile it");
  });

  it("offers an archived setup only to the trade that already holds it", async () => {
    const h = harness();
    await h.setups.setSetupStatus("owner", "setup-1", "archived");

    assert.deepEqual(
      [...(await h.setups.listAssignableSetups("owner"))].map((setup) => setup.id),
      [],
      "an archived setup is not a choice for a new trade",
    );
    assert.deepEqual(
      [...(await h.setups.listAssignableSetups("owner", "setup-1"))].map((setup) => setup.id),
      ["setup-1"],
      "the trade that already uses it still sees it",
    );
  });
});

/* ─────────────────────────────────────────────────────────── concurrency ───── */

describe("setup association transaction races", () => {
  it("shares a revision created by another Trade without overwriting it", async () => {
    const h = harness();
    const capturedAt = "2026-01-02T09:30:00.000Z";
    h.raceBeforeCommit(() => {
      h.put(`${SETUP}/revisions/3`, {
        setupId: "setup-1",
        revision: 3,
        name: "Main Pattern",
        market: "stocks",
        direction: "short",
        description: null,
        rules: rules("Wait for failed reclaim"),
        capturedAt,
      });
    });

    await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    assert.equal(h.store.get(`${SETUP}/revisions/3`)!.capturedAt, capturedAt);
    assert.equal(
      h.writes.filter((write) => write.path === `${SETUP}/revisions/3`).length,
      0,
      "the retried association reuses the concurrent snapshot",
    );
  });

  it("retries against the new setup revision when Playbook editing wins", async () => {
    const h = harness();
    h.raceBeforeCommit(() => {
      h.put(SETUP, setupDoc({
        revision: 4,
        rules: rules("Wait for failed reclaim + lower high"),
      }));
    });

    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    const trade = await h.trades.getTrade("owner", id);
    assert.equal(trade!.setup!.revision, 4);
    assert.equal(h.store.has(`${SETUP}/revisions/3`), false);
    const frozen = h.store.get(`${SETUP}/revisions/4`)! as {
      rules: Record<string, { text: string }[]>;
    };
    assert.equal(
      frozen.rules.entry[0].text,
      "Wait for failed reclaim + lower high",
    );
  });

  it("cannot commit a Trade after concurrent setup deletion wins", async () => {
    const h = harness();
    h.raceBeforeCommit(() => h.put(SETUP));

    await assert.rejects(
      h.trades.createTrade("owner", { ...input, setupId: "setup-1" }),
      /could not be found/,
    );
    assert.equal(
      [...h.store.keys()].some((key) => key.startsWith("users/owner/trades/")),
      false,
    );
  });

  it("retries permanent deletion and refuses when a concurrent association wins", async () => {
    const h = harness();
    h.raceBeforeCommit(() => {
      h.put("users/owner/trades/racing-trade", {
        setup: { setupId: "setup-1", revision: 3 },
      });
    });

    await assert.rejects(
      h.setups.deleteSetup("owner", "setup-1"),
      (error: Error) => error.constructor.name === "SetupInUseError",
    );
    assert.ok(h.store.has(SETUP));
  });
});

describe("permanent deletion and Trade history", () => {
  it("refuses a referenced setup, then permits deletion after its Trade is removed", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });

    await assert.rejects(
      h.setups.deleteSetup("owner", "setup-1"),
      (error: Error) => error.constructor.name === "SetupInUseError",
    );
    assert.ok(h.store.has(SETUP));

    await h.trades.deleteTrade("owner", id);
    assert.ok(h.store.has(SETUP), "deleting a Trade does not modify its setup");
    await h.setups.deleteSetup("owner", "setup-1");
    assert.equal(h.store.has(SETUP), false);
  });
});

/* ───────────────────────────────────────────────────────────── the queries ───── */

describe("finding the trades that used a setup", () => {
  it("finds this setup's trades and no others", async () => {
    const h = harness();
    h.put("users/owner/setups/setup-2", setupDoc({ name: "Other" }));

    const mine = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    await h.trades.createTrade("owner", { ...input, setupId: "setup-2" });
    await h.trades.createTrade("owner", { ...input });

    const found = await h.trades.listTradesForSetup("owner", "setup-1");
    // Spread first: the repository ran in another realm, and its Array is not this one.
    assert.deepEqual([...found].map((trade) => trade.id), [mine]);
    assert.equal(await h.trades.countTradesForSetup("owner", "setup-1"), 1);
  });

  it("never reaches outside the uid it was given", async () => {
    const h = harness();
    await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });

    assert.deepEqual([...(await h.trades.listTradesForSetup("stranger", "setup-1"))], []);
    assert.equal(await h.trades.countTradesForSetup("stranger", "setup-1"), 0);

    // Both queries are rooted at the uid's own trades collection, not a collection group.
    for (const query of h.queries) assert.match(query.path, /^users\/[^/]+\/trades$/);
  });

  it("counts nothing for a malformed setup id rather than scanning everything", async () => {
    const h = harness();
    await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    assert.equal(await h.trades.countTradesForSetup("owner", "../../trades"), 0);
    assert.deepEqual([...(await h.trades.listTradesForSetup("owner", "setup 1"))], []);
  });
});

/* ───────────────────────────────────────────────────────────────── reading ───── */

describe("reading a stored link back", () => {
  it("reads a trade written before the playbook existed as having no setup", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", input);
    const stored = { ...h.store.get(`users/owner/trades/${id}`)! };
    delete stored.setup;
    h.put(`users/owner/trades/${id}`, stored);

    assert.equal((await h.trades.getTrade("owner", id))!.setup, null);
  });

  it("refuses a link that names a setup without the revision it was taken at", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });

    for (const broken of [
      { setupId: "setup-1" },
      { setupId: "setup-1", revision: 3 },
      { setupId: "setup-1", revision: "3", associatedAt: "2026-01-02T11:00:00Z" },
      { setupId: "setup-1", revision: 0, associatedAt: "2026-01-02T11:00:00Z" },
      { revision: 3, associatedAt: "2026-01-02T11:00:00Z" },
    ]) {
      h.put(`users/owner/trades/${id}`, { ...h.store.get(`users/owner/trades/${id}`)!, setup: broken });
      await assert.rejects(
        () => h.trades.getTrade("owner", id),
        /invalid or missing field: setup/,
        JSON.stringify(broken),
      );
    }
  });

  it("refuses a frozen revision whose stored identity does not match its path", async () => {
    for (const patch of [
      { setupId: "setup-2" },
      { revision: 4 },
      { capturedAt: "2026-01-02 10:00" },
      { rules: { entry: [{ id: "rule-entry-1", text: "Only one section" }] } },
    ]) {
      const h = harness();
      await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
      h.put(`${SETUP}/revisions/3`, {
        ...h.store.get(`${SETUP}/revisions/3`),
        ...patch,
      });
      await assert.rejects(
        h.setups.getSetupRevision("owner", "setup-1", 3),
        /invalid or missing field/,
        JSON.stringify(patch),
      );
    }
  });

  it("does not leak the uid or a value when it logs a malformed link", async () => {
    const h = harness();
    const id = await h.trades.createTrade("owner", { ...input, setupId: "setup-1" });
    h.put(`users/owner/trades/${id}`, {
      ...h.store.get(`users/owner/trades/${id}`)!,
      setup: { setupId: "setup-1" },
    });
    await h.trades.getTrade("owner", id).catch(() => null);

    assert.ok(h.errors.length > 0);
    for (const message of h.errors) {
      assert.equal(message.includes("owner"), false, message);
    }
  });
});
