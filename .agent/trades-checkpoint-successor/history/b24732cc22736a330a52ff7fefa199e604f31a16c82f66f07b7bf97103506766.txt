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

const account: accounts.TradingAccount = {
  id: "account-1", name: "Cash", category: "cash", capitalKind: "cash",
  markets: ["stocks"], currency: "CAD", status: "active", broker: null,
  startingBalanceMinor: null, propFirm: null, accountSizeMinor: null, phase: null,
  lineageId: "account-1", sourceAccountId: null, timezone: "UTC", dayBoundaryMinutes: 0,
  rules: null, externalIds: [], createdAt: "2026-03-10T10:00:00Z", updatedAt: "2026-03-10T10:00:00Z",
};
const input: trades.TradeInput = {
  accountId: account.id, market: "stocks", symbol: "ABC", instrument: { market: "stocks", settlementCurrency: "CAD" },
  executions: [
    { sequence: 0, side: "buy", quantity: "1", price: "10", at: "2026-03-10T11:00:00Z", feeMinor: 0, externalId: null, fingerprint: null },
    { sequence: 1, side: "sell", quantity: "1", price: "11", at: "2026-03-10T12:00:00Z", feeMinor: 1, externalId: null, fingerprint: null },
  ],
};
function built(overrides: Partial<trades.TradeInput> = {}) {
  const result = trades.buildTrade({ ...input, ...overrides }, account);
  assert.ok(result.ok);
  return result.trade;
}

// Execute the actual repositories, including their circular function imports, with
// only the Admin SDK boundary replaced. No credentials or live database are used.
function harness(
  accountData: Record<string, unknown> = { ...account },
  tradeData: Record<string, unknown> = { ...built() },
  beforeCommit?: () => void,
) {
  const reads: string[] = [];
  const writes: { path: string; data: unknown }[] = [];
  const accountWrites: { path: string; data: unknown }[] = [];
  const dayWrites: { path: string; data: unknown }[] = [];
  const queries: { path: string; filters: unknown[][] }[] = [];
  const errors: string[] = [];
  const store = new Map<string, Record<string, unknown>>([
    ["users/owner/accounts/account-1", structuredClone(accountData)],
    ["users/owner/accounts/account-2", structuredClone(accountData)],
    ["users/owner/trades/trade-1", structuredClone(tradeData)],
  ]);
  const versions = new Map<string, number>();
  let attempts = 0;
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
        const matches = [...store.entries()].filter(([key, data]) =>
          key.startsWith(path + "/") && !key.slice(path.length + 1).includes("/") &&
          filters.every(([field, , value]) => data[String(field)] === value));
        const snapshot = (key: string, data?: Record<string, unknown>) => ({
          id: key.split("/").at(-1)!, exists: data !== undefined,
          data: () => data === undefined ? undefined : structuredClone(data),
        });
        if (aggregate) {
          queries.push({ path, filters });
          return { data: () => ({ count: matches.length }) };
        }
        return { ...snapshot(path, store.get(path)), docs: matches.map(([key, data]) => snapshot(key, data)), empty: matches.length === 0, size: matches.length };
      },
      set: async (data: Record<string, unknown>) => {
        put(path, data);
        accountWrites.push({ path, data });
      },
    };
  }
  type Ref = ReturnType<typeof ref>;
  const db = {
    collection: (name: string) => ref(name),
    runTransaction: async (callback: (transaction: unknown) => Promise<unknown>) => {
      for (let attempt = 0; attempt < 5; attempt++) {
        attempts++;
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
          const hook = beforeCommit;
          beforeCommit = undefined;
          hook();
        }
        if ([...observed].some(([path, version]) => (versions.get(path) ?? 0) !== version)) continue;
        // Check all preconditions before committing any write.
        for (const mutation of pending) {
          if (mutation.kind === "create") assert.equal(store.has(mutation.ref.path), false);
          if (mutation.kind === "update") assert.equal(store.has(mutation.ref.path), true);
          // merge needs no precondition: it creates the document when absent.
        }
        for (const mutation of pending) {
          const { path } = mutation.ref;
          const data = mutation.kind === "delete" ? undefined :
            mutation.kind === "update" || mutation.kind === "merge"
              ? { ...store.get(path), ...mutation.data }
              : mutation.data;
          put(path, data);
          /*
           * Three kinds of write now, and they are counted apart: the trade itself, the
           * account's coordination token, and the day rollup the trade moves.
           */
          const bucket = path.includes("/trades/")
            ? writes
            : path.includes("/days/")
              ? dayWrites
              : accountWrites;
          bucket.push({ path, data });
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
    runInNewContext(outputText, { exports, require: load, console: { error: (message: string) => errors.push(message) } });
    return exports;
  }
  return {
    repo: load("@/lib/firestore/trades") as typeof import("../lib/firestore/trades.ts"),
    accountsRepo: load("@/lib/firestore/accounts") as typeof import("../lib/firestore/accounts.ts"),
    reads, writes, accountWrites, dayWrites, queries, errors, store, put, attempts: () => attempts,
  };
}

const invalidCurrencies: unknown[] = [undefined, null, "", " ", "usd", " USD", "US", "USDD", "ZZZ", 123, {}, ["USD"]];

describe("Account starting-balance persistence", () => {
  const draft = (startingBalanceMinor: unknown): accounts.AccountDraft => ({
    name: "New cash account",
    category: "cash",
    markets: ["stocks"],
    currency: "CAD",
    broker: null,
    startingBalanceMinor,
    propFirm: null,
    accountSizeMinor: null,
    phase: null,
    sourceAccountId: null,
    capitalKind: "cash",
    timezone: "UTC",
    dayBoundaryMinutes: 0,
    rules: null,
    externalIds: [],
  } as unknown as accounts.AccountDraft);

  it("persists a valid positive safe-integer balance", async () => {
    const h = harness();
    const id = await h.accountsRepo.createAccount("owner", draft(1_000_000), null);
    assert.equal(id, "new-1");
    assert.equal(h.accountWrites.length, 1);
    assert.equal(h.accountWrites[0].path, "users/owner/accounts/new-1");
    assert.equal(
      (h.accountWrites[0].data as Record<string, unknown>).startingBalanceMinor,
      1_000_000,
    );
    assert.equal(
      (h.accountWrites[0].data as Record<string, unknown>).dayRollupGeneration,
      "initial-v1",
      "a new Account publishes a complete empty rollup",
    );
  });

  it("refuses every invalid runtime balance before create or update writes", async () => {
    for (const value of [null, undefined, 0, -1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      for (const operation of ["create", "update"] as const) {
        const h = harness();
        const request = operation === "create"
          ? h.accountsRepo.createAccount("owner", draft(value), null)
          : h.accountsRepo.updateAccount("owner", "account-1", draft(value), null);
        await assert.rejects(request, /valid positive starting balance/, `${operation}: ${String(value)}`);
        assert.equal(h.accountWrites.length, 0, `${operation}: ${String(value)}`);
      }
    }
  });

  it("continues to deserialize a legacy Account whose balance is absent", async () => {
    const h = harness({ ...account, startingBalanceMinor: undefined });
    assert.equal((await h.accountsRepo.getAccount("owner", "account-1"))?.startingBalanceMinor, null);

    await h.accountsRepo.updateAccount("owner", "account-1", draft(750_000), null);
    assert.equal((await h.accountsRepo.getAccount("owner", "account-1"))?.startingBalanceMinor, 750_000);
  });

  it("marks a legacy Account without rollup metadata as not yet rebuilt", async () => {
    const h = harness({ ...account, dayRollupGeneration: undefined });
    assert.equal((await h.accountsRepo.getAccount("owner", "account-1"))?.dayRollupGeneration, null);
  });

  it("round-trips the shared rule schema on a Funded account", async () => {
    const h = harness();
    const funded: accounts.AccountDraft = {
      ...draft(5_000_000),
      name: "Funded account",
      category: "prop",
      capitalKind: "funded",
      propFirm: "A Firm",
      accountSizeMinor: 5_000_000,
      phase: "funded_active",
      rules: {
        profitTargetMinor: 300_000,
        maxLossMinor: 200_000,
        dailyLossLimitMinor: 50_000,
        minTradingDays: 5,
      },
    };
    const id = await h.accountsRepo.createAccount("owner", funded, null);
    const saved = await h.accountsRepo.getAccount("owner", id);
    assert.equal(saved?.capitalKind, "funded");
    assert.deepEqual(saved?.rules ? { ...saved.rules } : null, {
      profitTargetMinor: 300_000,
      maxLossMinor: 200_000,
      dailyLossLimitMinor: 50_000,
      minTradingDays: 5,
    });
  });

  it("reads legacy drawdownType data without restoring it to the active rule model", async () => {
    const h = harness({
      ...account,
      rules: {
        profitTargetMinor: 300_000,
        maxLossMinor: 200_000,
        dailyLossLimitMinor: 50_000,
        minTradingDays: 5,
        drawdownType: "eod-trailing",
      },
    });
    const saved = await h.accountsRepo.getAccount("owner", "account-1");
    assert.deepEqual(saved?.rules ? { ...saved.rules } : null, {
      profitTargetMinor: 300_000,
      maxLossMinor: 200_000,
      dailyLossLimitMinor: 50_000,
      minTradingDays: 5,
    });
  });
});

describe("authoritative account currency", () => {
  it("rejects missing and malformed currencies at the builder without using supplied currency", () => {
    for (const currency of invalidCurrencies) {
      const result = trades.buildTrade({ ...input, currency: "USD" } as trades.TradeInput, { ...account, currency } as accounts.TradingAccount);
      assert.equal(result.ok, false, String(currency));
      if (!result.ok) {
        assert.equal(result.reason, "invalid-account-currency");
        assert.match(trades.describeTradeFailure(result), /account.*currency/);
      }
    }
  });
  it("resolves the owned account before writing and ignores supplied classification", async () => {
    for (const currency of ["USD", "CAD", "EUR", "JPY", "KWD"]) {
      for (const [category, phase, capitalKind] of [["cash", null, "cash"], ["prop", "funded_active", "funded"], ["prop", "evaluation_active", "evaluation"]] as const) {
        const h = harness({ ...account, currency, category, phase, capitalKind: "tampered" });
        await h.repo.createTrade("owner", { ...input, instrument: { market: "stocks", settlementCurrency: currency }, currency: "GBP", capitalKind: "tampered" } as trades.TradeInput);
        assert.equal(h.reads[0], "users/owner/accounts/account-1");
        assert.equal(h.writes.length, 1);
        assert.equal(h.writes[0].path, "users/owner/trades/new-1");
        const saved = h.writes[0].data as trades.Trade;
        assert.equal(saved.currency, currency);
        assert.equal(saved.capitalKind, capitalKind);
        assert.equal(saved.grossPnlMinor, Number(money.minorUnitsPerMajor(currency)));
      }
    }
  });
  it("invalid persisted account currencies prevent every write", async () => {
    for (const currency of invalidCurrencies) {
      const h = harness({ ...account, currency });
      await assert.rejects(h.repo.createTrade("owner", { ...input, currency: "USD" } as trades.TradeInput), /account.*invalid/);
      assert.equal(h.writes.length, 0);
      assert.match(h.errors[0], /currency/);
    }
  });
  it("refuses malformed persisted Account currencies on direct reads too", async () => {
    for (const currency of invalidCurrencies) {
      const h = harness({ ...account, currency });
      await assert.rejects(h.accountsRepo.getAccount("owner", "account-1"), /currency/);
      await assert.rejects(h.accountsRepo.listAccounts("owner"), /currency/);
    }
  });
  it("a missing or foreign account prevents a write", async () => {
    const h = harness();
    await assert.rejects(h.repo.createTrade("owner", { ...input, accountId: "foreign-account" }), /account/);
    assert.equal(h.writes.length, 0);
    assert.equal(h.reads[0], "users/owner/accounts/foreign-account");
  });
});

describe("persisted trade fields must not be invented", () => {
  it("rejects missing settlement currency on a persisted instrument", async () => {
    await assert.rejects(
      harness({ ...account }, { ...built(), instrument: { market: "stocks" } }).repo.getTrade("owner", "trade-1"),
      /instrument/,
    );
  });
  it("invalid currency fails single and list reads explicitly", async () => {
    for (const currency of invalidCurrencies) {
      const h = harness({ ...account }, { ...built(), currency });
      await assert.rejects(h.repo.getTrade("owner", "trade-1"), /currency/);
      await assert.rejects(h.repo.listTrades("owner"), /currency/);
    }
  });
  it("valid currencies round-trip unchanged", async () => {
    for (const currency of ["USD", "CAD", "EUR", "JPY", "KWD"]) {
      const result = trades.buildTrade({ ...input, instrument: { market: "stocks", settlementCurrency: currency } }, { ...account, currency });
      assert.ok(result.ok);
      if (!result.ok) continue;
      const h = harness({ ...account, currency }, result.trade);
      assert.equal((await h.repo.getTrade("owner", "trade-1"))?.currency, currency);
    }
  });
  it("missing required financial fields fail rather than defaulting", async () => {
    const required = ["revision", "accountId", "capitalKind", "currency", "market", "symbol", "direction", "status", "quantity", "quantityUnit", "remainingQuantity", "avgEntry", "avgExit", "executions", "openedAt", "closedAt", "createdAt", "updatedAt", "grossPnlMinor", "commissionMinor", "otherFeesMinor", "feesTotalMinor", "netPnlMinor", "tradingDay", "openTradingDay", "pnlMethod", "pnlSource"];
    for (const key of required) {
      const data: Record<string, unknown> = { ...built() };
      delete data[key];
      await assert.rejects(harness({ ...account }, data).repo.getTrade("owner", "trade-1"), new RegExp(key));
    }
  });
  it("null extra fees cannot become zero", async () => {
    await assert.rejects(harness({ ...account }, { ...built(), otherFeesMinor: null }).repo.getTrade("owner", "trade-1"), /otherFeesMinor/);
  });
  it("missing required execution fields fail", async () => {
    for (const key of ["sequence", "quantity", "price", "at", "feeMinor", "side", "fingerprint"]) {
      const data = built();
      delete (data.executions[0] as unknown as Record<string, unknown>)[key];
      await assert.rejects(harness({ ...account }, data).repo.getTrade("owner", "trade-1"), new RegExp(key));
    }
  });
  it("an open position without exits keeps optional fields optional", async () => {
    const data: Record<string, unknown> = { ...built({ executions: input.executions.slice(0, 1) }) };
    for (const key of ["closedAt", "avgExit", "reportedNetPnlMinor", "journal", "importId"]) delete data[key];
    const result = await harness({ ...account }, data).repo.getTrade("owner", "trade-1");
    assert.ok(result);
    assert.equal(result.closedAt, null);
    assert.equal(result.avgExit, null);
  });
  it("a partial exit requires its exit average even while open", async () => {
    const data: Record<string, unknown> = { ...built({ executions: [{ ...input.executions[0], quantity: "2" }, input.executions[1]] }) };
    delete data.avgExit;
    await assert.rejects(harness({ ...account }, data).repo.getTrade("owner", "trade-1"), /avgExit/);
  });
  it("account usage issues an uncapped total and six market counts under the owner", async () => {
    const h = harness();
    const usage = await h.accountsRepo.getAccountUsage("owner", "account-1");
    assert.equal(usage.tradeCount, 1);
    assert.equal(JSON.stringify(usage.marketsInUse), '["stocks"]');
    // Seven trade probes, then the two Finance counts that freeze type and currency.
    assert.equal(h.queries.length, 9);
    for (const query of h.queries.slice(0, 7)) {
      assert.equal(query.path, "users/owner/trades");
      assert.deepEqual(query.filters[0], ["accountId", "==", "account-1"]);
    }
    assert.deepEqual(h.queries.slice(7).map((query) => query.path), [
      "users/owner/accounts/account-1/financeEntries",
      "users/owner/accounts/account-1/financeEvaluations",
    ]);
    assert.equal(usage.financeRecordCount, 0);
  });

  it("rejects unsupported persisted FIFO instead of relabeling it", async () => {
    await assert.rejects(
      harness({ ...account }, { ...built(), pnlMethod: "fifo" }).repo.getTrade("owner", "trade-1"),
      /pnlMethod/,
    );
  });

  /*
   * Replaces a test that refused "reported" outright, which was right while buildTrade
   * could never produce it. It can now — but only alongside the figure it adopted and the
   * bound that admitted it, so the claim on its own is still worth nothing.
   */
  it("rejects a reported P&L source that carries none of its evidence", async () => {
    await assert.rejects(
      harness({ ...account }, { ...built(), pnlSource: "reported" }).repo.getTrade("owner", "trade-1"),
      /reportedNetPnlMinor/,
    );
  });

  it("rejects unsafe persisted money and fees", async () => {
    for (const field of [
      "grossPnlMinor",
      "commissionMinor",
      "otherFeesMinor",
      "feesTotalMinor",
      "netPnlMinor",
      "reportedNetPnlMinor",
    ]) {
      await assert.rejects(
        harness({ ...account }, { ...built(), [field]: Number.MAX_SAFE_INTEGER + 1 }).repo.getTrade("owner", "trade-1"),
        new RegExp(field),
      );
    }
  });

  it("rederives persisted financial fields and rejects every disagreement", async () => {
    const mutations: [string, unknown][] = [
      ["direction", "short"],
      ["status", "open"],
      ["quantity", "2"],
      ["remainingQuantity", "1"],
      ["avgEntry", "9"],
      ["avgExit", "12"],
      ["openedAt", "2026-03-10T10:59:00Z"],
      ["closedAt", "2026-03-10T12:01:00Z"],
      ["grossPnlMinor", 99],
      ["commissionMinor", 0],
      ["feesTotalMinor", 0],
      ["netPnlMinor", 100],
      ["quantityUnit", "contracts"],
    ];
    for (const [field, value] of mutations) {
      await assert.rejects(
        harness({ ...account }, { ...built(), [field]: value }).repo.getTrade("owner", "trade-1"),
        new RegExp(field),
        field,
      );
    }
  });

  it("rejects persisted timestamps and trading days that are not real", async () => {
    for (const [field, value] of [
      ["createdAt", "2026-03-10T10:00:00"],
      ["updatedAt", "2026-02-30T10:00:00Z"],
      ["tradingDay", "2026-02-30"],
      ["openTradingDay", "2026-13-01"],
    ] as const) {
      await assert.rejects(
        harness({ ...account }, { ...built(), [field]: value }).repo.getTrade("owner", "trade-1"),
        new RegExp(field),
      );
    }
  });

  it("rebuilds updates from executions and the newly resolved owned account", async () => {
    const usdInput: trades.TradeInput = { ...input, instrument: { market: "stocks", settlementCurrency: "USD" } };
    const originalResult = trades.buildTrade(usdInput, { ...account, currency: "USD" });
    assert.ok(originalResult.ok);
    if (!originalResult.ok) return;
    const original = originalResult.trade;
    const h = harness({ ...account, currency: "USD", capitalKind: "tampered" }, original);
    await h.repo.updateTrade(
      "owner",
      "trade-1",
      { ...usdInput, accountId: "account-2", currency: "GBP", capitalKind: "funded", grossPnlMinor: -999 } as never,
      original.revision,
    );
    assert.equal(h.reads[0], "users/owner/trades/trade-1");
    assert.equal(h.reads[1], "users/owner/accounts/account-1");
    assert.equal(h.reads[2], "users/owner/accounts/account-2");
    assert.equal(h.writes.length, 1);
    const saved = h.writes[0].data as trades.Trade;
    assert.equal(saved.accountId, "account-2");
    assert.equal(saved.currency, "USD");
    assert.equal(saved.capitalKind, "cash");
    assert.equal(saved.grossPnlMinor, 100);
    assert.equal(saved.createdAt, original.createdAt);
  });

  it("refuses an update whose reassignment would require currency conversion", async () => {
    const existingResult = trades.buildTrade({ ...input, instrument: { market: "stocks", settlementCurrency: "GBP" } }, { ...account, currency: "GBP" });
    assert.ok(existingResult.ok);
    if (!existingResult.ok) return;
    const h = harness({ ...account, markets: ["stocks", "forex"], currency: "GBP" }, existingResult.trade);
    await assert.rejects(
      h.repo.updateTrade("owner", "trade-1", {
        ...input,
        accountId: "account-2",
        market: "forex",
        instrument: { market: "forex", base: "EUR", quote: "USD", lotSize: "100000", pipSize: "0.0001" },
        executions: [
          { ...input.executions[0], price: "1.1" },
          { ...input.executions[1], price: "1.2" },
        ],
      }, existingResult.trade.revision),
      /calculates P&L in USD.*GBP/,
    );
    assert.equal(h.writes.length, 0);
  });

  it("rejects valid-looking persisted classification that disagrees with the account", async () => {
    await assert.rejects(
      harness({ ...account, capitalKind: "cash" }, { ...built(), capitalKind: "funded" }).repo.getTrade("owner", "trade-1"),
      /capitalKind/,
    );
    await assert.rejects(
      harness({ ...account, currency: "USD" }, { ...built(), currency: "CAD" }).repo.getTrade("owner", "trade-1"),
      /currency/,
    );
    await assert.rejects(
      harness({ ...account, markets: ["crypto"] }, built()).repo.getTrade("owner", "trade-1"),
      /market/,
    );
  });

  it("rejects persisted trading days that disagree with the account boundary", async () => {
    await assert.rejects(
      harness({ ...account, dayBoundaryMinutes: 10 * 60 }, built()).repo.getTrade("owner", "trade-1"),
      /openTradingDay/,
    );
  });

  it("rejects account fields that can change financial interpretation", async () => {
    for (const mutation of [
      { category: "unknown" },
      { markets: ["stocks", "unknown"] },
      { timezone: "not-a-zone" },
      { dayBoundaryMinutes: 1440 },
      { status: "unknown" },
      { startingBalanceMinor: Number.MAX_SAFE_INTEGER + 1 },
      { rules: { profitTargetMinor: Number.MAX_SAFE_INTEGER + 1 } },
    ]) {
      const h = harness({ ...account, ...mutation });
      await assert.rejects(h.repo.createTrade("owner", input), /account.*invalid/);
      assert.equal(h.writes.length, 0);
    }
  });
});

describe("transaction and revision safety", () => {
  const accountPath = "users/owner/accounts/account-1";
  const tradePath = "users/owner/trades/trade-1";
  const firstRequest = "11111111-1111-4111-8111-111111111111";
  const nextRequest = "22222222-2222-4222-8222-222222222222";

  it("creates the trade and its Account coordination token atomically", async () => {
    const h = harness();
    const id = await h.repo.createTrade("owner", input);
    assert.equal(id, "new-1");
    assert.equal(h.attempts(), 1);
    assert.equal(h.writes.length, 1);
    assert.equal(h.accountWrites.length, 1);
    assert.equal((h.writes[0].data as trades.Trade).revision, 1);
    assert.equal(typeof h.store.get(accountPath)?.tradeMutationToken, "string");
  });

  it("persists first and subsequent manual creates under separate stable request ids", async () => {
    const h = harness();
    const firstId = await h.repo.createTrade("owner", input, firstRequest);
    const nextId = await h.repo.createTrade("owner", input, nextRequest);

    assert.equal(firstId, `manual-${firstRequest}`);
    assert.equal(nextId, `manual-${nextRequest}`);
    assert.equal(h.writes.length, 2);
    assert.deepEqual(
      h.writes.map((write) => write.path),
      [
        `users/owner/trades/manual-${firstRequest}`,
        `users/owner/trades/manual-${nextRequest}`,
      ],
    );
    assert.equal((await h.repo.getTrade("owner", firstId))?.accountId, account.id);
    assert.equal((await h.repo.getTrade("owner", nextId))?.accountId, account.id);
  });

  it("turns a sequential retry after a committed response loss into the same Trade", async () => {
    const h = harness();
    const created = await h.repo.createTrade("owner", input, firstRequest);
    const retried = await h.repo.createTrade("owner", input, firstRequest);

    assert.equal(retried, created);
    assert.equal(h.writes.length, 1);
    assert.equal(h.accountWrites.length, 1);
    assert.equal((await h.repo.getTradeForCreateRequest("owner", firstRequest))?.id, created);
  });

  it("serializes simultaneous submissions for one save attempt into one Trade", async () => {
    const h = harness();
    const ids = await Promise.all([
      h.repo.createTrade("owner", input, firstRequest),
      h.repo.createTrade("owner", input, firstRequest),
    ]);

    assert.deepEqual(ids, [`manual-${firstRequest}`, `manual-${firstRequest}`]);
    assert.equal(h.writes.length, 1);
    assert.equal(h.accountWrites.length, 1);
  });

  it("rejects malformed save attempt ids before reading or writing Firestore", async () => {
    for (const requestId of ["", "not-a-uuid", "../trade", "11111111-1111-1111-8111-111111111111"]) {
      const h = harness();
      await assert.rejects(h.repo.createTrade("owner", input, requestId), /save request.*invalid/);
      assert.equal(h.reads.length, 0);
      assert.equal(h.writes.length + h.accountWrites.length, 0);
    }
  });

  it("refuses archived Accounts without any writes", async () => {
    const h = harness({ ...account, status: "archived" });
    await assert.rejects(h.repo.createTrade("owner", input), /archived/);
    assert.equal(h.writes.length + h.accountWrites.length, 0);
  });

  it("retries and rejects creation if the Account is deleted before commit", async () => {
    const h = harness({ ...account }, built(), () => h.put(accountPath));
    await assert.rejects(h.repo.createTrade("owner", input), /account.*missing/);
    assert.equal(h.attempts(), 2);
    assert.equal(h.writes.length + h.accountWrites.length, 0);
  });

  it("revalidates changed currency, markets and status after transaction conflicts", async () => {
    for (const mutation of [
      { currency: "USD" }, { markets: ["forex"] }, { status: "archived" },
    ]) {
      const h = harness({ ...account }, built(), () => h.put(accountPath, { ...account, ...mutation }));
      await assert.rejects(h.repo.createTrade("owner", input));
      assert.equal(h.attempts(), 2);
      assert.equal(h.writes.length + h.accountWrites.length, 0);
    }
  });

  it("rederives authoritative capitalKind from the retried Account snapshot", async () => {
    const h = harness({ ...account }, built(), () => h.put(accountPath, {
      ...account, category: "prop", phase: "funded_active", capitalKind: "tampered",
    }));
    await h.repo.createTrade("owner", input);
    assert.equal(h.attempts(), 2);
    assert.equal((h.writes[0].data as trades.Trade).capitalKind, "funded");
  });

  it("allows exactly one of two competing edits based on the same revision", async () => {
    const h = harness();
    const basis = (await h.repo.getTrade("owner", "trade-1"))!;
    const result = await Promise.allSettled([
      h.repo.updateTrade("owner", "trade-1", { ...input, otherFeesMinor: 2 }, basis.revision),
      h.repo.updateTrade("owner", "trade-1", { ...input, otherFeesMinor: 3 }, basis.revision),
    ]);
    assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
    const rejected = result.find((r) => r.status === "rejected");
    assert.ok(rejected?.status === "rejected");
    assert.ok(rejected.reason instanceof h.repo.TradeConflictError);
    assert.equal(h.writes.length, 1);
    const saved = await h.repo.getTrade("owner", "trade-1");
    assert.equal(saved?.revision, 2);
    assert.equal(saved?.createdAt, basis.createdAt);
    assert.equal(saved?.netPnlMinor, 97);
    await assert.rejects(h.repo.updateTrade("owner", "trade-1", input, basis.revision), /changed since/);
    assert.equal(h.writes.length, 1);
    await h.repo.updateTrade("owner", "trade-1", { ...input, otherFeesMinor: 4 }, saved!.revision);
    const refreshed = await h.repo.getTrade("owner", "trade-1");
    assert.equal(refreshed?.revision, 3);
    assert.equal(refreshed?.netPnlMinor, 95);
    assert.equal(refreshed?.createdAt, basis.createdAt);
  });

  it("rejects absent, invalid and unsafe editing revisions", async () => {
    for (const revision of [undefined, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      const h = harness();
      await assert.rejects(h.repo.updateTrade("owner", "trade-1", input, revision as number), /revision/);
      assert.equal(h.writes.length + h.accountWrites.length, 0);
    }
  });

  it("does not recreate a trade deleted while an edit is in flight", async () => {
    const h = harness({ ...account }, built(), () => h.put(tradePath));
    await assert.rejects(h.repo.updateTrade("owner", "trade-1", input, 1), /not found/);
    assert.equal(h.store.has(tradePath), false);
    assert.equal(h.writes.length, 0);
  });

  it("rechecks the target Account when reassignment races with its deletion", async () => {
    const h = harness({ ...account }, built(), () => h.put("users/owner/accounts/account-2"));
    await assert.rejects(h.repo.updateTrade("owner", "trade-1", { ...input, accountId: "account-2" }, 1), /account.*missing/);
    assert.equal(h.writes.length + h.accountWrites.length, 0);
    assert.equal(h.store.get(tradePath)?.accountId, "account-1");
  });

  it("prevents an Account deletion based on stale empty usage", async () => {
    const h = harness({ ...account }, built(), () => {
      h.put(tradePath, built());
      h.put(accountPath, { ...account, tradeMutationToken: "concurrent-create" });
    });
    h.put(tradePath);
    await assert.rejects(h.accountsRepo.deleteAccount("owner", "account-1"), /owns trades/);
    assert.equal(h.attempts(), 2);
    assert.equal(h.store.has(accountPath), true);
    assert.equal(h.accountWrites.length, 0);
  });

  it("refuses Account deletion while an owned import session exists without writing", async () => {
    const h = harness();
    h.put(tradePath);
    h.put("users/owner/importSessions/owned-session", { accountId: "account-1" });
    const before = structuredClone([...h.store]);
    await assert.rejects(h.accountsRepo.deleteAccount("owner", "account-1"), /Account owns import sessions/);
    assert.deepEqual([...h.store], before);
    assert.equal(h.attempts(), 1);
    assert.equal(h.writes.length + h.accountWrites.length + h.dayWrites.length, 0);
    assert.equal(h.reads.includes("users/owner/importSessions"), true);
  });

  it("deletes an unused Account with no matching import sessions while preserving other accounts and users", async () => {
    const h = harness();
    h.put(tradePath);
    h.put("users/owner/importSessions/other-account-session", { accountId: "account-2" });
    h.put("users/other/importSessions/foreign-session", { accountId: "account-1" });
    h.put("users/other/accounts/account-1", { ...account });
    const preserved = structuredClone([...h.store].filter(([path]) => path !== accountPath));
    await h.accountsRepo.deleteAccount("owner", "account-1");
    assert.equal(h.store.has(accountPath), false);
    assert.deepEqual([...h.store], preserved);
    assert.equal(h.attempts(), 1);
    assert.equal(h.writes.length + h.dayWrites.length, 0);
    assert.deepEqual(h.accountWrites, [{ path: accountPath, data: undefined }]);
    assert.ok(h.reads.every((path) => path.startsWith("users/owner/")));
    assert.equal(h.reads.includes("users/owner/importSessions"), true);
  });

  it("prevents currency, timezone, boundary and market edits based on stale empty usage", async () => {
    for (const mutation of [
      { currency: "USD" }, { timezone: "America/New_York" },
      { dayBoundaryMinutes: 120 }, { markets: ["forex"] as markets.Market[] },
    ]) {
      const h = harness({ ...account }, built(), () => {
        h.put(tradePath, built());
        h.put(accountPath, { ...account, tradeMutationToken: "concurrent-create" });
      });
      h.put(tradePath);
      // A starting balance because every written account needs one; this test is about
      // the stale-usage refusal, and the draft has to get past that guard to reach it.
      const draft = { ...account, startingBalanceMinor: 1_000_000, ...mutation };
      await assert.rejects(h.accountsRepo.updateAccount("owner", "account-1", draft, null), /cannot/);
      assert.equal(h.attempts(), 2);
      assert.equal(h.accountWrites.length, 0);
    }
  });

  it("reconciles persisted ordering and rederives intentional sequence edits", async () => {
    const at = "2026-03-10T11:00:00Z";
    const executions: executions.Execution[] = [
      { ...input.executions[0], sequence: 0, at, quantity: "2", price: "10" },
      { ...input.executions[0], sequence: 1, at, quantity: "2", price: "20" },
      { ...input.executions[1], sequence: 2, at, quantity: "1", price: "30", feeMinor: 0 },
    ];
    const h = harness({ ...account }, built({ executions }));
    const basis = (await h.repo.getTrade("owner", "trade-1"))!;
    assert.equal(basis.grossPnlMinor, 1500);
    assert.deepEqual(basis.executions.map((e) => e.sequence), [0, 1, 2]);
    const reordered = executions.map((e) => ({ ...e, sequence: e.sequence === 1 ? 2 : e.sequence === 2 ? 1 : 0 }));
    await h.repo.updateTrade("owner", "trade-1", { ...input, executions: reordered }, basis.revision);
    assert.equal((await h.repo.getTrade("owner", "trade-1"))?.grossPnlMinor, 2000);
    const tampered = { ...built({ executions }), executions: built({ executions: reordered }).executions };
    await assert.rejects(harness({ ...account }, tampered).repo.getTrade("owner", "trade-1"), /grossPnlMinor/);
  });
});

/* ────────────────────────────────── P&L provenance, through the repository ───── */

/**
 * Everything here goes through the real reader, because the failures it guards against
 * only happen on the way out. A document that writes cleanly and cannot be read back is
 * the worst shape a defect of this kind takes: nothing looks wrong until the page it is
 * needed on refuses to open.
 */
describe("P&L provenance and fingerprints on the way back out", () => {
  const repeated: trades.TradeInput = {
    ...input,
    executions: [
      { sequence: 0, side: "buy", quantity: "250", price: "2.00", at: "2026-03-10T11:00:00Z", feeMinor: 0, externalId: null, fingerprint: null },
      { sequence: 1, side: "buy", quantity: "250", price: "2.00", at: "2026-03-10T11:00:00Z", feeMinor: 0, externalId: null, fingerprint: null },
      { sequence: 2, side: "sell", quantity: "500", price: "2.10", at: "2026-03-10T12:00:00Z", feeMinor: 0, externalId: null, fingerprint: null },
    ],
  };

  /*
   * The regression. Two fills identical in every published field get an occurrence number
   * on the second, and the reader used to recompute them one at a time — producing the
   * unnumbered form for both and rejecting a trade it had just written.
   */
  it("reads back a trade holding two identical fills", async () => {
    const trade = built(repeated);
    assert.equal(trade.executions[0].fingerprint !== trade.executions[1].fingerprint, true,
      "the two are told apart when written");

    const read = await harness({ ...account }, { ...trade }).repo.getTrade("owner", "trade-1");
    assert.ok(read, "and the trade opens again afterwards");
    assert.equal(read!.executions.length, 3);
    assert.equal(read!.quantity, "500", "neither fill was lost");
  });

  it("still refuses a fingerprint that was tampered with", async () => {
    const trade = built(repeated);
    const tampered = { ...trade, executions: trade.executions.map((e, i) => i === 1 ? { ...e, fingerprint: "nonsense" } : e) };
    await assert.rejects(
      harness({ ...account }, tampered).repo.getTrade("owner", "trade-1"),
      /fingerprint/,
    );
  });

  /*
   * A thousand shares, so one tick of the source's own precision is ten dollars and there
   * is room for a difference that is neither rounding in the last place nor absurd.
   */
  const sized: trades.TradeInput = {
    ...input,
    executions: [
      { sequence: 0, side: "buy", quantity: "1000", price: "10.00", at: "2026-03-10T11:00:00Z", feeMinor: 0, externalId: null, fingerprint: null },
      { sequence: 1, side: "sell", quantity: "1000", price: "10.10", at: "2026-03-10T12:00:00Z", feeMinor: 0, externalId: null, fingerprint: null },
    ],
  };
  const sourced = {
    ...sized,
    source: "import" as const,
    reportedNetPnlMinor: 9780,
    sourcePrecision: { pricesAreExact: false, priceScale: 2 },
  };

  /* Every trade written before provenance existed, which is all of them. */
  it("reads a legacy trade with no provenance fields as derived and unadjusted", async () => {
    const trade = built() as Record<string, unknown>;
    delete trade.pnlAdjustmentMinor;
    delete trade.pnlBoundMinor;

    const read = await harness({ ...account }, trade).repo.getTrade("owner", "trade-1");
    assert.ok(read);
    assert.equal(read!.pnlAdjustmentMinor, 0);
    assert.equal(read!.pnlBoundMinor, null);
    assert.equal(read!.pnlSource, "derived");
    assert.ok(read!.feesTotalMinor !== null, "Legacy fees remain known.");
    assert.equal(read!.netPnlMinor, read!.grossPnlMinor - read!.feesTotalMinor);
  });

  it("round-trips a trade whose figure came from its source", async () => {
    const trade = built(sourced);
    assert.equal(trade.grossPnlMinor, 10_000, "(10.10 − 10.00) × 1000");
    assert.equal(trade.pnlSource, "reported");
    assert.equal(trade.pnlAdjustmentMinor, -220);
    assert.equal(trade.pnlBoundMinor, 1000);
    assert.equal(trade.netPnlMinor, 9780);

    const read = await harness({ ...account }, { ...trade }).repo.getTrade("owner", "trade-1");
    assert.ok(read);
    assert.equal(read!.netPnlMinor, 9780);
    assert.equal(read!.pnlSource, "reported");
    assert.equal(read!.pnlAdjustmentMinor, trade.pnlAdjustmentMinor);
    assert.ok(read!.feesTotalMinor !== null && read!.pnlAdjustmentMinor !== null, "Legacy fees and reconciliation adjustment remain known.");
    assert.equal(
      read!.netPnlMinor,
      read!.grossPnlMinor - read!.feesTotalMinor + read!.pnlAdjustmentMinor,
      "and the identity still closes",
    );
  });

  /* An adjustment is only ever legitimate inside the bound that admitted it. */
  it("refuses an adjustment that no longer sits inside its own bound", async () => {
    const trade = built(sourced);
    await assert.rejects(
      harness({ ...account }, { ...trade, pnlBoundMinor: 1 }).repo.getTrade("owner", "trade-1"),
      /pnlAdjustmentMinor/,
    );
  });

  it("refuses an adjustment on a trade claiming to be derived", async () => {
    await assert.rejects(
      harness({ ...account }, { ...built(), pnlAdjustmentMinor: 25 }).repo.getTrade("owner", "trade-1"),
      /netPnlMinor|pnlAdjustmentMinor/,
    );
  });

  it("refuses a reported figure with nothing reported", async () => {
    const trade = built(sourced);
    await assert.rejects(
      harness({ ...account }, { ...trade, reportedNetPnlMinor: null }).repo.getTrade("owner", "trade-1"),
      /reportedNetPnlMinor/,
    );
  });

  it("refuses a net that does not close the identity", async () => {
    const trade = built(sourced);
    await assert.rejects(
      harness({ ...account }, { ...trade, netPnlMinor: 999 }).repo.getTrade("owner", "trade-1"),
      /netPnlMinor/,
    );
  });
});
