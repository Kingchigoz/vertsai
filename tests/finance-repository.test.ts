import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import * as finance from "../lib/trading/finance.ts";
import * as allocationDomain from "../lib/trading/payout-allocation.ts";
import type { TradingAccount } from "../lib/trading/accounts.ts";

/*
 * The real Finance repository, run against an in-memory stand-in for the Admin SDK.
 * Transactions stage their writes and commit them only if the callback succeeds, and
 * every read must come before any write, as Firestore requires. No credentials and no
 * live database are involved.
 */
type Data = Record<string, unknown>;

function harness(accounts: Partial<TradingAccount>[] = [{}]) {
  const store = new Map<string, Data>();
  for (const overrides of accounts) {
    const account = {
      id: "acct", name: "MAX50", category: "prop", capitalKind: "funded", phase: "funded_active", currency: "USD",
      ...overrides,
    };
    store.set(`users/owner/accounts/${account.id}`, account);
  }

  function snapshot(path: string) {
    const data = store.get(path);
    return { id: path.split("/").at(-1)!, exists: data !== undefined, ref: ref(path), data: () => (data ? structuredClone(data) : undefined) };
  }
  function ref(path: string, filters: [string, unknown][] = []): Ref {
    return {
      path,
      filters,
      id: path.split("/").at(-1)!,
      collection: (name: string) => ref(`${path}/${name}`),
      doc: (id: string) => ref(`${path}/${id}`),
      where: (field: string, _op: string, value: unknown) => ref(path, [...filters, [field, value]]),
      get: async () => read(ref(path, filters)),
    };
  }
  interface Ref {
    path: string;
    filters: [string, unknown][];
    id: string;
    collection: (name: string) => Ref;
    doc: (id: string) => Ref;
    where: (field: string, op: string, value: unknown) => Ref;
    get: () => Promise<unknown>;
  }
  function read(target: Ref) {
    const children = [...store.keys()].filter(
      (key) => key.startsWith(`${target.path}/`) && !key.slice(target.path.length + 1).includes("/") &&
        target.filters.every(([field, value]) => store.get(key)![field] === value),
    );
    return { ...snapshot(target.path), docs: children.map(snapshot) };
  }

  const db = {
    collection: (name: string) => ref(name),
    runTransaction: async <T,>(callback: (tx: unknown) => Promise<T>): Promise<T> => {
      const staged: (() => void)[] = [];
      const tx = {
        get: async (target: Ref) => {
          assert.equal(staged.length, 0, "Firestore requires reads before writes");
          return read(target);
        },
        create: (target: Ref, data: Data) => staged.push(() => {
          assert.ok(!store.has(target.path), `create over an existing ${target.path}`);
          store.set(target.path, structuredClone(data));
        }),
        update: (target: Ref, data: Data) => staged.push(() => {
          assert.ok(store.has(target.path), `update of a missing ${target.path}`);
          store.set(target.path, { ...store.get(target.path), ...structuredClone(data) });
        }),
        delete: (target: Ref) => staged.push(() => store.delete(target.path)),
      };
      const result = await callback(tx);
      for (const write of staged) write();
      return result;
    },
  };

  const modules: Record<string, unknown> = {
    "server-only": {},
    "@/lib/firestore/admin": { getAdminDb: () => db },
    "@/lib/firestore/accounts": {
      getAccount: async (_uid: string, id: string, tx: { get: (r: Ref) => Promise<{ exists: boolean; data: () => Data }> }) => {
        const snap = await tx.get(ref(`users/owner/accounts/${id}`));
        return snap.exists ? snap.data() : null;
      },
    },
    "@/lib/trading/finance": finance,
    "@/lib/trading/payout-allocation": allocationDomain,
  };
  const exports = {};
  const source = readFileSync(new URL("../lib/firestore/finance.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      assert.ok(name in modules, `unexpected import ${name}`);
      return modules[name];
    },
    console: { error: () => {} },
  });
  const repo = exports as typeof import("../lib/firestore/finance.ts");
  const at = (suffix: string) => store.get(`users/owner/accounts/acct/${suffix}`);
  const count = (collection: string) => [...store.keys()].filter((k) => k.startsWith(`users/owner/accounts/acct/${collection}/`)).length;
  return { repo, store, at, count };
}

function payoutDraft(amountMinor = 125_000, status: finance.PayoutStatus = "received"): finance.EntryDraft {
  return {
    category: "payout", direction: "in", occurredOn: "2026-09-21", amountMinor, description: "September payout",
    notes: "", evaluationId: null, payout: { grossMinor: null, splitBps: null, status }, withdrawal: null,
  };
}

function lines(payoutMinor: number) {
  const result = allocationDomain.validateAllocation({
    payoutMinor, currency: "USD", mode: "percent",
    lines: [{ key: "savings", label: "", percent: "60" }, { key: "taxes", label: "", percent: "40" }],
  });
  assert.ok(result.ok);
  return result.lines;
}

describe("payouts are recorded exactly once", () => {
  it("writes nothing for a repeated request id", async () => {
    const h = harness();
    const first = await h.repo.createEntry("owner", "acct", "request-0001", payoutDraft());
    const second = await h.repo.createEntry("owner", "acct", "request-0001", payoutDraft(999));
    assert.deepEqual({ ...first }, { id: "request-0001", duplicate: false });
    assert.deepEqual({ ...second }, { id: "request-0001", duplicate: true });
    assert.equal(h.count("financeEntries"), 1);
    assert.equal(h.at("financeEntries/request-0001")!.amountMinor, 125_000);
    assert.equal(h.at("financeEntries/request-0001")!.currency, "USD");
  });

  it("refuses a payout on an account that is not funded", async () => {
    const h = harness([{ capitalKind: "evaluation", phase: "evaluation_active" }]);
    await assert.rejects(h.repo.createEntry("owner", "acct", "request-0001", payoutDraft()), /cannot record/);
    assert.equal(h.count("financeEntries"), 0);
  });
});

describe("payout → allocation lifecycle", () => {
  async function withPayout() {
    const h = harness();
    await h.repo.createEntry("owner", "acct", "payout-0001", payoutDraft());
    return h;
  }

  it("allocates a received payout once and refuses a second first-time allocation", async () => {
    const h = await withPayout();
    await h.repo.saveAllocation("owner", "acct", "payout-0001", null, { mode: "percent", lines: lines(125_000), notes: "" });
    assert.equal(h.at("payoutAllocations/payout-0001")!.revision, 1);
    await assert.rejects(
      h.repo.saveAllocation("owner", "acct", "payout-0001", null, { mode: "percent", lines: lines(125_000), notes: "" }),
      /already allocated/,
    );
    assert.equal(h.count("payoutAllocations"), 1);
    assert.equal(h.count("financeEntries"), 1, "allocating never writes a ledger entry");
  });

  it("edits the same allocation in place and refuses a stale revision", async () => {
    const h = await withPayout();
    await h.repo.saveAllocation("owner", "acct", "payout-0001", null, { mode: "percent", lines: lines(125_000), notes: "" });
    await h.repo.saveAllocation("owner", "acct", "payout-0001", 1, { mode: "percent", lines: lines(125_000), notes: "Edited" });
    assert.equal(h.at("payoutAllocations/payout-0001")!.revision, 2);
    assert.equal(h.at("payoutAllocations/payout-0001")!.notes, "Edited");
    await assert.rejects(
      h.repo.saveAllocation("owner", "acct", "payout-0001", 1, { mode: "percent", lines: lines(125_000), notes: "" }),
      /changed somewhere else/,
    );
    assert.equal(h.count("payoutAllocations"), 1);
  });

  it("refuses lines that do not add up to the payout as stored now", async () => {
    const h = await withPayout();
    await assert.rejects(
      h.repo.saveAllocation("owner", "acct", "payout-0001", null, { mode: "percent", lines: lines(100_000), notes: "" }),
      /no longer adds up/,
    );
  });

  it("refuses to allocate a pending payout", async () => {
    const h = harness();
    await h.repo.createEntry("owner", "acct", "payout-0002", payoutDraft(125_000, "pending"));
    await assert.rejects(
      h.repo.saveAllocation("owner", "acct", "payout-0002", null, { mode: "percent", lines: lines(125_000), notes: "" }),
      /Only a received payout/,
    );
  });

  it("deletes the allocation only, leaving the payout to be allocated again", async () => {
    const h = await withPayout();
    const payoutBefore = structuredClone(h.at("financeEntries/payout-0001"));
    await h.repo.saveAllocation("owner", "acct", "payout-0001", null, { mode: "percent", lines: lines(125_000), notes: "" });
    await h.repo.deleteAllocation("owner", "acct", "payout-0001", 1);
    assert.equal(h.at("payoutAllocations/payout-0001"), undefined);
    assert.deepEqual(h.at("financeEntries/payout-0001"), payoutBefore);
    await h.repo.saveAllocation("owner", "acct", "payout-0001", null, { mode: "percent", lines: lines(125_000), notes: "" });
    assert.equal(h.count("payoutAllocations"), 1);
  });

  it("deleting a payout removes its allocation in the same transaction", async () => {
    const h = await withPayout();
    await h.repo.saveAllocation("owner", "acct", "payout-0001", null, { mode: "percent", lines: lines(125_000), notes: "" });
    const outcome = await h.repo.deleteEntry("owner", "acct", "payout-0001", 1);
    assert.deepEqual({ ...outcome }, { removedAllocation: true });
    assert.equal(h.count("financeEntries"), 0);
    assert.equal(h.count("payoutAllocations"), 0);
  });

  it("refuses to change an allocated payout's amount or status, but allows its words", async () => {
    const h = await withPayout();
    await h.repo.saveAllocation("owner", "acct", "payout-0001", null, { mode: "percent", lines: lines(125_000), notes: "" });
    await assert.rejects(h.repo.updateEntry("owner", "acct", "payout-0001", 1, payoutDraft(120_000)), /amount/);
    await assert.rejects(h.repo.updateEntry("owner", "acct", "payout-0001", 1, payoutDraft(125_000, "pending")), /status/);
    await h.repo.updateEntry("owner", "acct", "payout-0001", 1, { ...payoutDraft(), description: "Renamed" });
    assert.equal(h.at("financeEntries/payout-0001")!.description, "Renamed");
  });
});

function withdrawalDraft(amountMinor = 40_000, status: finance.WithdrawalStatus = "completed"): finance.EntryDraft {
  return {
    category: "withdrawal", direction: "transfer", occurredOn: "2026-09-21", amountMinor, description: "Withdrawal to bank",
    notes: "", evaluationId: null, payout: null, withdrawal: { status },
  };
}

describe("personal withdrawal → allocation lifecycle", () => {
  const personal = [{ capitalKind: "cash" as const, category: "cash" as const, phase: null, name: "Personal", propFirm: null }];
  async function withWithdrawal(status: finance.WithdrawalStatus = "completed") {
    const h = harness(personal);
    await h.repo.createEntry("owner", "acct", "withdrawal-0001", withdrawalDraft(40_000, status));
    return h;
  }

  it("records a withdrawal once, as one transfer entry, however often it is submitted", async () => {
    const h = harness(personal);
    await h.repo.createEntry("owner", "acct", "withdrawal-0001", withdrawalDraft());
    const again = await h.repo.createEntry("owner", "acct", "withdrawal-0001", withdrawalDraft(1));
    assert.equal(again.duplicate, true);
    assert.equal(h.count("financeEntries"), 1);
    const stored = h.at("financeEntries/withdrawal-0001")!;
    assert.deepEqual([stored.category, stored.direction, stored.amountMinor], ["withdrawal", "transfer", 40_000]);
    assert.deepEqual(stored.withdrawal, { status: "completed" });
    assert.equal(stored.payout, null, "a withdrawal is never dressed up as a payout");
  });

  it("refuses a withdrawal on a funded or evaluation account", async () => {
    for (const overrides of [{}, { capitalKind: "evaluation" as const, phase: "evaluation_active" as const }]) {
      const h = harness([overrides]);
      await assert.rejects(h.repo.createEntry("owner", "acct", "withdrawal-0001", withdrawalDraft()), /cannot record/);
      assert.equal(h.count("financeEntries"), 0);
    }
  });

  it("allocates a completed withdrawal once, edits it in place, and never writes another entry", async () => {
    const h = await withWithdrawal();
    await h.repo.saveAllocation("owner", "acct", "withdrawal-0001", null, { mode: "percent", lines: lines(40_000), notes: "" });
    await assert.rejects(
      h.repo.saveAllocation("owner", "acct", "withdrawal-0001", null, { mode: "percent", lines: lines(40_000), notes: "" }),
      /already allocated/,
    );
    await h.repo.saveAllocation("owner", "acct", "withdrawal-0001", 1, { mode: "percent", lines: lines(40_000), notes: "Edited" });
    assert.equal(h.at("payoutAllocations/withdrawal-0001")!.revision, 2);
    assert.equal(h.count("payoutAllocations"), 1);
    assert.equal(h.count("financeEntries"), 1);
  });

  it("refuses to allocate a pending or cancelled withdrawal", async () => {
    for (const status of ["pending", "cancelled"] as const) {
      const h = await withWithdrawal(status);
      await assert.rejects(
        h.repo.saveAllocation("owner", "acct", "withdrawal-0001", null, { mode: "percent", lines: lines(40_000), notes: "" }),
        /completed withdrawal/,
      );
      assert.equal(h.count("payoutAllocations"), 0);
    }
  });

  it("deleting the allocation returns the withdrawal untouched, ready to allocate again", async () => {
    const h = await withWithdrawal();
    const before = structuredClone(h.at("financeEntries/withdrawal-0001"));
    await h.repo.saveAllocation("owner", "acct", "withdrawal-0001", null, { mode: "percent", lines: lines(40_000), notes: "" });
    await h.repo.deleteAllocation("owner", "acct", "withdrawal-0001", 1);
    assert.equal(h.count("payoutAllocations"), 0);
    assert.deepEqual(h.at("financeEntries/withdrawal-0001"), before);
  });

  it("deleting a withdrawal removes its allocation in the same transaction, leaving no orphan", async () => {
    const h = await withWithdrawal();
    await h.repo.saveAllocation("owner", "acct", "withdrawal-0001", null, { mode: "percent", lines: lines(40_000), notes: "" });
    const outcome = await h.repo.deleteEntry("owner", "acct", "withdrawal-0001", 1);
    assert.deepEqual({ ...outcome }, { removedAllocation: true });
    assert.equal(h.count("financeEntries"), 0);
    assert.equal(h.count("payoutAllocations"), 0);
  });

  it("refuses to change an allocated withdrawal's amount or status, but allows its words", async () => {
    const h = await withWithdrawal();
    await h.repo.saveAllocation("owner", "acct", "withdrawal-0001", null, { mode: "percent", lines: lines(40_000), notes: "" });
    await assert.rejects(h.repo.updateEntry("owner", "acct", "withdrawal-0001", 1, withdrawalDraft(39_000)), /amount/);
    await assert.rejects(h.repo.updateEntry("owner", "acct", "withdrawal-0001", 1, withdrawalDraft(40_000, "pending")), /status/);
    await h.repo.updateEntry("owner", "acct", "withdrawal-0001", 1, { ...withdrawalDraft(), description: "Renamed" });
    assert.equal(h.at("financeEntries/withdrawal-0001")!.description, "Renamed");
  });
});

function draftOf(category: finance.FinanceCategory, amountMinor = 2_500_000): finance.EntryDraft {
  return {
    category, direction: finance.directionOf(category), occurredOn: "2026-10-01", amountMinor, description: finance.FINANCE_CATEGORY_LABELS[category],
    notes: "", evaluationId: null, payout: null, withdrawal: null,
  };
}

describe("personal deposits", () => {
  const personal = [{ capitalKind: "cash" as const, category: "cash" as const, phase: null, name: "Personal", propFirm: null }];

  it("records a deposit once, as one transfer entry with no payout or withdrawal details", async () => {
    const h = harness(personal);
    await h.repo.createEntry("owner", "acct", "deposit-0001", draftOf("deposit"));
    const again = await h.repo.createEntry("owner", "acct", "deposit-0001", draftOf("deposit", 1));
    assert.equal(again.duplicate, true);
    assert.equal(h.count("financeEntries"), 1);
    const stored = h.at("financeEntries/deposit-0001")!;
    assert.deepEqual([stored.category, stored.direction, stored.amountMinor, stored.payout, stored.withdrawal], ["deposit", "transfer", 2_500_000, null, null]);
  });

  it("round-trips through toEntry as a deposit", async () => {
    const h = harness(personal);
    await h.repo.createEntry("owner", "acct", "deposit-0001", draftOf("deposit"));
    const read = h.repo.toEntry("deposit-0001", h.at("financeEntries/deposit-0001")!);
    assert.deepEqual([read.category, read.direction, read.amountMinor, read.payout, read.withdrawal], ["deposit", "transfer", 2_500_000, null, null]);
    assert.throws(() => h.repo.toEntry("x", { ...h.at("financeEntries/deposit-0001")!, direction: "in" }), /direction/);
  });

  it("refuses a deposit on a funded or evaluation account", async () => {
    for (const overrides of [{}, { capitalKind: "evaluation" as const, phase: "evaluation_active" as const }]) {
      const h = harness([overrides]);
      await assert.rejects(h.repo.createEntry("owner", "acct", "deposit-0001", draftOf("deposit")), /cannot record/);
      assert.equal(h.count("financeEntries"), 0);
    }
  });

  it("refuses to turn a funded or evaluation entry into a deposit", async () => {
    for (const overrides of [{}, { capitalKind: "evaluation" as const, phase: "evaluation_active" as const }]) {
      const h = harness([overrides]);
      await h.repo.createEntry("owner", "acct", "cost-0001", draftOf("platform_data", 4_900));
      await assert.rejects(h.repo.updateEntry("owner", "acct", "cost-0001", 1, draftOf("deposit")), /cannot record/);
      assert.equal(h.at("financeEntries/cost-0001")!.category, "platform_data");
    }
  });

  it("lets a personal cost recorded by mistake be corrected into a deposit, in place", async () => {
    const h = harness(personal);
    await h.repo.createEntry("owner", "acct", "cost-0001", draftOf("platform_data"));
    await h.repo.updateEntry("owner", "acct", "cost-0001", 1, draftOf("deposit"));
    const stored = h.at("financeEntries/cost-0001")!;
    assert.deepEqual([stored.category, stored.direction, stored.revision], ["deposit", "transfer", 2]);
    assert.equal(h.count("financeEntries"), 1, "corrected, not duplicated");
  });

  it("never allocates a deposit, a refund, other income or an expense", async () => {
    const h = harness(personal);
    for (const category of ["deposit", "refund", "other_income", "platform_data"] as const) {
      await h.repo.createEntry("owner", "acct", `${category}-0001`.replace("_", "-"), draftOf(category, 40_000));
      await assert.rejects(
        h.repo.saveAllocation("owner", "acct", `${category}-0001`.replace("_", "-"), null, { mode: "percent", lines: lines(40_000), notes: "" }),
        /Only a received payout or a completed withdrawal/,
      );
    }
    assert.equal(h.count("payoutAllocations"), 0);
  });
});

describe("evaluations and their fees", () => {
  const draft: finance.EvaluationDraft = { startedOn: "2026-08-20", endedOn: null, status: "active", result: "", notes: "", feeMinor: 9_700 };

  function evaluationAccount() {
    return harness([{ capitalKind: "evaluation", phase: "evaluation_active" }]);
  }

  it("writes the evaluation and exactly one fee entry, once", async () => {
    const h = evaluationAccount();
    await h.repo.createEvaluation("owner", "acct", "eval-00001", draft);
    const again = await h.repo.createEvaluation("owner", "acct", "eval-00001", draft);
    assert.equal(again.duplicate, true);
    assert.equal(h.count("financeEvaluations"), 1);
    assert.equal(h.count("financeEntries"), 1);
    const fee = h.at("financeEntries/eval-00001-fee")!;
    assert.equal(fee.category, "evaluation");
    assert.equal(fee.evaluationId, "eval-00001");
    assert.equal(h.at("financeEvaluations/eval-00001")!.feeEntryId, "eval-00001-fee");
    assert.equal("amountMinor" in h.at("financeEvaluations/eval-00001")!, false, "the evaluation stores no money");
  });

  it("changes the fee in place, and removes it when the evaluation becomes free", async () => {
    const h = evaluationAccount();
    await h.repo.createEvaluation("owner", "acct", "eval-00001", draft);
    await h.repo.updateEvaluation("owner", "acct", "eval-00001", 1, { ...draft, feeMinor: 16_500, status: "passed", endedOn: "2026-09-01" });
    assert.equal(h.at("financeEntries/eval-00001-fee")!.amountMinor, 16_500);
    assert.equal(h.count("financeEntries"), 1);
    await h.repo.updateEvaluation("owner", "acct", "eval-00001", 2, { ...draft, feeMinor: 0 });
    assert.equal(h.count("financeEntries"), 0);
    assert.equal(h.at("financeEvaluations/eval-00001")!.feeEntryId, null);
  });

  it("refuses to delete an evaluation that other charges still reference, then deletes it with its fee", async () => {
    const h = evaluationAccount();
    await h.repo.createEvaluation("owner", "acct", "eval-00001", draft);
    await h.repo.createEntry("owner", "acct", "reset-00001", {
      category: "reset", direction: "out", occurredOn: "2026-08-25", amountMinor: 7_500, description: "Reset", notes: "",
      evaluationId: "eval-00001", payout: null, withdrawal: null,
    });
    await assert.rejects(h.repo.deleteEvaluation("owner", "acct", "eval-00001", 1), /1 other charge/);
    await h.repo.deleteEntry("owner", "acct", "reset-00001", 1);
    await h.repo.deleteEvaluation("owner", "acct", "eval-00001", 1);
    assert.equal(h.count("financeEvaluations"), 0);
    assert.equal(h.count("financeEntries"), 0);
  });

  it("never lets an evaluation fee be edited or deleted as a loose transaction", async () => {
    const h = evaluationAccount();
    await h.repo.createEvaluation("owner", "acct", "eval-00001", draft);
    await assert.rejects(h.repo.deleteEntry("owner", "acct", "eval-00001-fee", 1), /deleting its evaluation/);
  });

  it("refuses an evaluation on a funded account", async () => {
    const h = harness();
    await assert.rejects(h.repo.createEvaluation("owner", "acct", "eval-00001", draft), /evaluation accounts/);
  });
});

describe("the one cross-account read", () => {
  it("is imported by nothing in Finance except the break-even (finance-standing, shared by the header and Overview)", () => {
    const importers: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx?$/.test(entry.name) && readFileSync(new URL(`../${path}`, import.meta.url), "utf8").includes("readLinkedSourceEntries")) {
          importers.push(path);
        }
      }
    };
    for (const dir of ["app", "components", "lib"]) walk(dir);
    assert.deepEqual(importers.sort(), ["app/app/finance/finance-standing.ts", "lib/firestore/finance.ts"]);
  });
});
