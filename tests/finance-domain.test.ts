import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { TradingAccount } from "../lib/trading/accounts.ts";
import {
  categoriesFor,
  directionOf,
  isAllocatableSource,
  shareFromSplit,
  transactionCategoriesFor,
  validateEntryInput,
  validateEvaluationInput,
  allocatedPayoutEditRefusal,
  type FinanceEntry,
} from "../lib/trading/finance.ts";
import {
  allocationState,
  allocationTotals,
  breakEven,
  cashFlowByMonth,
  checkBreakEvenSource,
  completedWithdrawalsByMonth,
  evaluationSummary,
  linkedAcquisition,
  partitionByCurrency,
  payoutSummary,
  personalCashFlow,
  personalCashFlowByMonth,
  summarize,
  withdrawalSummary,
} from "../lib/trading/finance-metrics.ts";
import { resolvePeriod, parsePeriodKey, monthsBetween } from "../lib/trading/finance-period.ts";
import {
  allocationReconciles,
  largestRemainder,
  parsePercentBps,
  validateAllocation,
  validatePlan,
  type PayoutAllocation,
} from "../lib/trading/payout-allocation.ts";

function account(overrides: Partial<TradingAccount> = {}): TradingAccount {
  return {
    id: "funded-a", name: "MAX50", category: "prop", markets: ["futures"], currency: "USD",
    capitalKind: "funded", status: "active", broker: null, startingBalanceMinor: 5_000_000,
    propFirm: "Trade The Pool", accountSizeMinor: 5_000_000, phase: "funded_active",
    timezone: "UTC", dayBoundaryMinutes: 0, rules: null, externalIds: [],
    lineageId: "eval-1", sourceAccountId: null, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

let seq = 0;
function entry(overrides: Partial<FinanceEntry> & Pick<FinanceEntry, "category" | "amountMinor">): FinanceEntry {
  return {
    id: `e${++seq}`, direction: directionOf(overrides.category), occurredOn: "2026-03-10", currency: "USD",
    description: "", notes: "", evaluationId: null,
    payout: overrides.category === "payout" ? { grossMinor: null, splitBps: null, status: "received" } : null,
    withdrawal: overrides.category === "withdrawal" ? { status: "completed" } : null,
    revision: 1, createdAt: `2026-03-10T00:00:${String(seq).padStart(2, "0")}Z`, updatedAt: "",
    ...overrides,
  };
}

describe("ledger categories", () => {
  it("allows payouts only on funded accounts", () => {
    assert.ok(categoriesFor("funded").includes("payout"));
    assert.ok(!categoriesFor("evaluation").includes("payout"));
    assert.ok(!categoriesFor("cash").includes("payout"));
  });

  it("never offers an evaluation fee as a free-standing transaction", () => {
    for (const kind of ["cash", "funded", "evaluation"] as const) {
      assert.ok(!transactionCategoriesFor(kind).includes("evaluation"));
    }
    assert.ok(transactionCategoriesFor("funded").includes("payout"));
    assert.ok(!transactionCategoriesFor("evaluation").includes("payout"));
  });

  it("refuses a payout on an evaluation account however the request is shaped", () => {
    const result = validateEntryInput(
      { category: "payout", occurredOn: "2026-03-01", amount: "100", description: "", notes: "", status: "received" },
      { capitalKind: "evaluation", currency: "USD" },
    );
    assert.equal(result.ok, false);
  });
});

describe("entry validation", () => {
  const funded = { capitalKind: "funded" as const, currency: "USD" };
  const base = { category: "payout", occurredOn: "2026-09-21", amount: "", description: "", notes: "", status: "received" };

  it("computes the share exactly from gross and split when the share is left blank", () => {
    const result = validateEntryInput({ ...base, gross: "1250.00", split: "80" }, funded);
    assert.ok(result.ok);
    assert.equal(result.draft.amountMinor, 100_000);
    assert.deepEqual(result.draft.payout, { grossMinor: 125_000, splitBps: 8000, status: "received" });
  });

  it("rounds a split share half-even to the cent, never by float", () => {
    assert.equal(shareFromSplit(1, 5000), 0); // 0.5 cent → even
    assert.equal(shareFromSplit(3, 5000), 2); // 1.5 cents → even
    assert.equal(shareFromSplit(33_333, 3333), 11_110); // 11109.8889 rounds to nearest
  });

  it("refuses a share larger than the gross", () => {
    const result = validateEntryInput({ ...base, gross: "100", amount: "150" }, funded);
    assert.equal(result.ok, false);
  });

  it("refuses more decimals than the currency has instead of rounding", () => {
    const result = validateEntryInput({ ...base, category: "platform_data", amount: "10.005" }, funded);
    assert.equal(result.ok, false);
    const yen = validateEntryInput({ ...base, category: "platform_data", amount: "10.5" }, { capitalKind: "funded", currency: "JPY" });
    assert.equal(yen.ok, false);
  });

  it("refuses zero, negative and non-numeric amounts", () => {
    for (const amount of ["0", "-5", "abc", "NaN", "Infinity", "1e5"]) {
      assert.equal(validateEntryInput({ ...base, category: "platform_data", amount }, funded).ok, false, amount);
    }
  });

  it("requires an evaluation's fee (0 is an honest free evaluation) and a coherent end", () => {
    const ev = { capitalKind: "evaluation" as const, currency: "USD" };
    const input = { startedOn: "2026-04-01", endedOn: "", status: "active", result: "", notes: "", fee: "" };
    assert.equal(validateEvaluationInput(input, ev).ok, false);
    assert.ok(validateEvaluationInput({ ...input, fee: "0" }, ev).ok);
    assert.equal(validateEvaluationInput({ ...input, fee: "97", status: "failed", endedOn: "2026-03-01" }, ev).ok, false);
    assert.equal(validateEvaluationInput({ ...input, fee: "97" }, { capitalKind: "funded", currency: "USD" }).ok, false);
  });

  it("protects an allocated payout's money but not its words", () => {
    const payout = entry({ category: "payout", amountMinor: 100_000 });
    const same = { category: "payout" as const, direction: "in" as const, occurredOn: "2026-04-02", amountMinor: 100_000, description: "Renamed", notes: "x", evaluationId: null, payout: payout.payout, withdrawal: null };
    assert.equal(allocatedPayoutEditRefusal(payout, same), null);
    assert.match(allocatedPayoutEditRefusal(payout, { ...same, amountMinor: 90_000 })!, /amount/);
    assert.match(allocatedPayoutEditRefusal(payout, { ...same, payout: { ...payout.payout!, status: "pending" } })!, /status/);
  });
});

describe("allocation arithmetic", () => {
  it("splits exactly, handing leftover cents to the largest remainders", () => {
    assert.deepEqual(largestRemainder(100_001, [3334, 3333, 3333]), [33_341, 33_330, 33_330]);
    assert.deepEqual(largestRemainder(100, [1, 1, 1]), [34, 33, 33]);
    assert.equal(largestRemainder(125_000, [4000, 2500, 2000, 1000, 500]).reduce((a, b) => a + b), 125_000);
  });

  it("reconciles a percentage allocation to the payout to the cent", () => {
    const result = validateAllocation({
      payoutMinor: 125_000, currency: "USD", mode: "percent",
      lines: [
        { key: "personal_income", label: "", percent: "40" },
        { key: "savings", label: "", percent: "25" },
        { key: "taxes", label: "", percent: "20" },
        { key: "new_evaluations", label: "", percent: "10" },
        { key: "trading_tools", label: "", percent: "5" },
      ],
    });
    assert.ok(result.ok);
    assert.deepEqual(result.lines.map((l) => l.amountMinor), [50_000, 31_250, 25_000, 12_500, 6_250]);
    assert.ok(allocationReconciles(result.lines, 125_000));
  });

  it("refuses totals that are not exactly 100%, over 100%, negative, NaN or too precise", () => {
    const run = (percents: string[]) =>
      validateAllocation({ payoutMinor: 10_000, currency: "USD", mode: "percent", lines: percents.map((percent, i) => ({ key: ["savings", "taxes", "personal_income"][i], label: "", percent })) });
    assert.equal(run(["50", "49.99"]).ok, false);
    assert.equal(run(["60", "50"]).ok, false);
    assert.equal(run(["101"]).ok, false);
    assert.equal(run(["-10", "110"]).ok, false);
    assert.equal(run(["NaN", "100"]).ok, false);
    assert.equal(run(["Infinity"]).ok, false);
    assert.equal(run(["33.333", "66.667"]).ok, false);
    assert.equal(parsePercentBps("12.5"), 1250);
  });

  it("refuses amounts that do not add up to the payout, or exceed it", () => {
    const run = (amounts: string[]) =>
      validateAllocation({ payoutMinor: 10_000, currency: "USD", mode: "amount", lines: amounts.map((amount, i) => ({ key: ["savings", "taxes"][i], label: "", amount })) });
    assert.equal(run(["50", "49.99"]).ok, false);
    assert.equal(run(["150"]).ok, false);
    assert.equal(run(["60", "50"]).ok, false);
    const ok = run(["66.67", "33.33"]);
    assert.ok(ok.ok);
    assert.equal(ok.lines.reduce((a, l) => a + l.bps, 0), 10_000);
  });

  it("refuses duplicate categories, including a custom name that repeats a preset", () => {
    const dup = validateAllocation({
      payoutMinor: 10_000, currency: "USD", mode: "percent",
      lines: [{ key: "savings", label: "", percent: "50" }, { key: "savings", label: "", percent: "50" }],
    });
    assert.equal(dup.ok, false);
    const alias = validateAllocation({
      payoutMinor: 10_000, currency: "USD", mode: "percent",
      lines: [{ key: "savings", label: "", percent: "50" }, { key: "", label: "  savings ", percent: "50" }],
    });
    assert.equal(alias.ok, false);
    const caseDup = validateAllocation({
      payoutMinor: 10_000, currency: "USD", mode: "percent",
      lines: [{ key: "", label: "Emergency fund", percent: "50" }, { key: "", label: "emergency FUND", percent: "50" }],
    });
    assert.equal(caseDup.ok, false);
  });

  it("accepts a named custom category and keys it stably", () => {
    const result = validateAllocation({
      payoutMinor: 10_000, currency: "USD", mode: "percent",
      lines: [{ key: "", label: "Emergency fund", percent: "30" }, { key: "savings", label: "", percent: "70" }],
    });
    assert.ok(result.ok);
    assert.equal(result.lines[0].key, "custom:emergency-fund");
    assert.equal(result.lines[0].custom, true);
  });

  it("holds a default plan to exactly 100%", () => {
    assert.equal(validatePlan([{ key: "savings", label: "", percent: "90" }]).ok, false);
    assert.ok(validatePlan([{ key: "savings", label: "", percent: "60" }, { key: "taxes", label: "", percent: "40" }]).ok);
  });
});

describe("canonical metrics", () => {
  const ledger = [
    entry({ category: "reset", amountMinor: 7_500 }),
    entry({ category: "activation", amountMinor: 14_900 }),
    entry({ category: "payout", amountMinor: 100_000 }),
    entry({ category: "payout", amountMinor: 50_000, payout: { grossMinor: null, splitBps: null, status: "pending" } }),
    entry({ category: "payout", amountMinor: 70_000, payout: { grossMinor: null, splitBps: null, status: "rejected" } }),
    entry({ category: "refund", amountMinor: 2_500 }),
  ];

  it("counts only received payouts as payouts, and refunds as money in but not payouts", () => {
    const s = summarize(ledger);
    assert.equal(s.spentMinor, 22_400);
    assert.equal(s.payoutsMinor, 100_000);
    assert.equal(s.refundsMinor, 2_500);
    assert.equal(s.moneyInMinor, 102_500);
    assert.equal(s.netMinor, 80_100);
    assert.equal(s.pendingPayoutsMinor, 50_000);
    assert.ok(Math.abs(s.roi! - 80_100 / 22_400) < 1e-12);
  });

  it("reports ROI as unavailable when nothing was spent", () => {
    assert.equal(summarize([entry({ category: "payout", amountMinor: 100 })]).roi, null);
    assert.equal(summarize([]).roi, null);
  });

  it("keeps another currency out of every total", () => {
    const { counted, mismatched } = partitionByCurrency([...ledger, entry({ category: "reset", amountMinor: 999, currency: "EUR" })], "USD");
    assert.equal(mismatched.length, 1);
    assert.equal(summarize(counted).spentMinor, 22_400);
  });

  it("draws empty months as real zeros and excludes pending money from cash flow", () => {
    const months = cashFlowByMonth(ledger, { from: "2026-01-01", to: "2026-03-31" }, "2026-03-31");
    assert.deepEqual(months.map((m) => m.month), ["2026-01", "2026-02", "2026-03"]);
    assert.equal(months[0].netMinor, 0);
    assert.equal(months[2].inMinor, 102_500);
    assert.equal(months[2].cumulativeMinor, 80_100);
  });

  it("summarises payouts from received ones only", () => {
    const p = payoutSummary(ledger);
    assert.equal(p.receivedCount, 1);
    assert.equal(p.averageMinor, 100_000);
    assert.equal(p.pendingCount, 1);
    assert.equal(p.rejectedCount, 1);
  });

  it("derives evaluation cost from the ledger, so a fee is never counted twice", () => {
    const fee = entry({ category: "evaluation", amountMinor: 9_700, evaluationId: "ev1" });
    const evals = [{ id: "ev1", startedOn: "2026-03-01", endedOn: null, status: "passed" as const, result: "", notes: "", feeEntryId: fee.id, revision: 1, createdAt: "", updatedAt: "" }];
    const s = evaluationSummary(evals, [fee, entry({ category: "reset", amountMinor: 7_500, evaluationId: "ev1" })], 2);
    assert.equal(s.costMinor, 17_200);
    assert.equal(summarize([fee]).spentMinor, 9_700);
    assert.equal(s.passRate, 1);
    assert.equal(s.averagePerFundedMinor, 8_600);
  });

  it("resolves periods in the account's own calendar", () => {
    assert.deepEqual(resolvePeriod("last-3-months", "2026-01-15"), { key: "last-3-months", label: "Last 3 months", from: "2025-11-01", to: "2026-01-15" });
    assert.equal(parsePeriodKey("all-accounts"), "this-year");
    assert.equal(monthsBetween("2025-11-20", "2026-02-01").length, 4);
  });
});

describe("break-even attribution", () => {
  const source = account({ id: "eval-1", name: "50K Eval", capitalKind: "evaluation", phase: "evaluation_passed", lineageId: "eval-1" });
  const a = account({ id: "funded-a", name: "Funded A", sourceAccountId: "eval-1" });
  const b = account({ id: "funded-b", name: "Funded B", sourceAccountId: "eval-1" });
  const all = [source, a, b];
  const sourceLedger = [entry({ category: "evaluation", amountMinor: 10_000, evaluationId: "ev" })];

  it("attributes the full source cost to each linked funded account without creating an expense", () => {
    for (const funded of [a, b]) {
      const check = checkBreakEvenSource(funded, all);
      assert.ok(check.ok);
      const linked = linkedAcquisition(funded, check.source, sourceLedger, all);
      assert.equal(linked.state, "included");
      assert.equal(linked.state === "included" && linked.acquisitionMinor, 10_000);
      assert.deepEqual(linked.state === "included" && linked.sharedWith, [funded === a ? "Funded B" : "Funded A"]);
      const be = breakEven([entry({ category: "payout", amountMinor: 4_000 })], linked);
      assert.equal(be.investedMinor, 10_000);
      assert.equal(be.remainingMinor, 6_000);
      assert.equal(be.ownSpentMinor, 0, "the source cost is never the funded account's own spend");
    }
    // The ledger itself still holds one $100 expense.
    assert.equal(summarize(sourceLedger).spentMinor, 10_000);
  });

  it("uses only the explicit link, never names or firms", () => {
    const unlinked = account({ id: "funded-c", name: "50K Eval Funded", sourceAccountId: null });
    assert.deepEqual(checkBreakEvenSource(unlinked, [...all, unlinked]), { ok: false, state: "none" });
    assert.deepEqual(checkBreakEvenSource(account({ id: "x", sourceAccountId: "missing" }), all), { ok: false, state: "none" });
  });

  it("excludes a source in another currency or that is not an evaluation, and says why", () => {
    const eur = account({ id: "eval-2", name: "EUR Eval", capitalKind: "evaluation", phase: "evaluation_passed", currency: "EUR" });
    const check = checkBreakEvenSource(account({ sourceAccountId: "eval-2" }), [eur]);
    assert.equal(check.ok, false);
    assert.equal(!check.ok && check.state, "excluded");
    const cash = account({ id: "cash-1", category: "cash", capitalKind: "cash", phase: null });
    assert.equal(checkBreakEvenSource(account({ sourceAccountId: "cash-1" }), [cash]).ok, false);
  });

  it("does not apply to anything but a funded account", () => {
    assert.deepEqual(checkBreakEvenSource(source, all), { ok: false, state: "none" });
  });
});

describe("allocation state", () => {
  const received = entry({ category: "payout", amountMinor: 125_000 });
  const pending = entry({ category: "payout", amountMinor: 50_000, payout: { grossMinor: null, splitBps: null, status: "pending" } });
  const allocation: PayoutAllocation = {
    payoutId: received.id, currency: "USD", payoutAmountMinor: 125_000, mode: "percent", notes: "",
    lines: [
      { key: "savings", label: "Savings", custom: false, bps: 6000, amountMinor: 75_000 },
      { key: "taxes", label: "Taxes", custom: false, bps: 4000, amountMinor: 50_000 },
    ],
    allocatedAt: "", updatedAt: "", revision: 1,
  };

  it("makes every received payout unallocated until an allocation references it", () => {
    const state = allocationState([received, pending], []);
    assert.deepEqual(state.unallocated.map((e) => e.id), [received.id]);
    assert.deepEqual(state.awaiting.map((e) => e.id), [pending.id]);
  });

  it("moves it to allocated once one does, and back when it is removed", () => {
    const allocated = allocationState([received], [allocation]);
    assert.equal(allocated.unallocated.length, 0);
    assert.equal(allocated.allocated[0].reconciles, true);
    assert.equal(allocationState([received], []).unallocated.length, 1);
  });

  it("never sums an allocation that no longer reconciles", () => {
    const drifted = allocationState([{ ...received, amountMinor: 120_000 }], [allocation]);
    assert.equal(drifted.allocated[0].reconciles, false);
    assert.equal(allocationTotals(drifted.allocated).totalMinor, 0);
    assert.equal(allocationTotals(allocationState([received], [allocation]).allocated).totalMinor, 125_000);
  });

  it("reports an allocation whose payout is gone as orphaned rather than showing it", () => {
    assert.equal(allocationState([], [allocation]).orphaned.length, 1);
  });
});

/*
 * A withdrawal is the trader's own money leaving a personal account. It is recorded once,
 * on the ledger, and is neither income nor a cost: moving your own money does not make or
 * lose any. Once completed it is allocated exactly as a received payout is.
 */
describe("personal withdrawals", () => {
  const personal = { capitalKind: "cash" as const, currency: "USD" };
  const base = { category: "withdrawal", occurredOn: "2026-09-21", amount: "400.00", description: "", notes: "", status: "completed" };

  it("are offered on personal accounts only", () => {
    assert.ok(categoriesFor("cash").includes("withdrawal"));
    assert.ok(!categoriesFor("funded").includes("withdrawal"));
    assert.ok(!categoriesFor("evaluation").includes("withdrawal"));
    assert.equal(validateEntryInput(base, { capitalKind: "funded", currency: "USD" }).ok, false);
  });

  it("validate to one transfer entry with their status, never a payout", () => {
    const result = validateEntryInput(base, personal);
    assert.ok(result.ok);
    assert.equal(result.draft.category, "withdrawal");
    assert.equal(result.draft.direction, "transfer");
    assert.equal(result.draft.amountMinor, 40_000);
    assert.deepEqual(result.draft.withdrawal, { status: "completed" });
    assert.equal(result.draft.payout, null);
    assert.equal(result.draft.description, "Withdrawal");
  });

  it("require a known status", () => {
    const result = validateEntryInput({ ...base, status: "received" }, personal);
    assert.equal(result.ok, false);
    assert.ok(!result.ok && result.errors.status);
  });

  it("are never counted as money in, money out, net, ROI or cash flow", () => {
    const ledger = [
      entry({ category: "platform_data", amountMinor: 10_000 }),
      entry({ category: "withdrawal", amountMinor: 40_000 }),
      entry({ category: "withdrawal", amountMinor: 5_000, withdrawal: { status: "pending" } }),
    ];
    const s = summarize(ledger);
    assert.equal(s.spentMinor, 10_000);
    assert.equal(s.moneyInMinor, 0);
    assert.equal(s.netMinor, -10_000);
    assert.equal(s.payoutsMinor, 0);
    const months = cashFlowByMonth(ledger, { from: "2026-03-01", to: "2026-03-31" }, "2026-03-31");
    assert.deepEqual([months[0].inMinor, months[0].outMinor], [0, 10_000]);
  });

  it("are summarised from completed ones only", () => {
    const w = withdrawalSummary([
      entry({ category: "withdrawal", amountMinor: 40_000, occurredOn: "2026-03-10" }),
      entry({ category: "withdrawal", amountMinor: 12_345, occurredOn: "2026-04-02" }),
      entry({ category: "withdrawal", amountMinor: 5_000, withdrawal: { status: "pending" } }),
      entry({ category: "withdrawal", amountMinor: 9_000, withdrawal: { status: "cancelled" } }),
      entry({ category: "other_income", amountMinor: 1_000 }),
    ]);
    assert.equal(w.completedCount, 2);
    assert.equal(w.totalMinor, 52_345);
    assert.equal(w.latest?.amountMinor, 12_345);
    assert.deepEqual([w.pendingCount, w.pendingMinor, w.cancelledCount], [1, 5_000, 1]);
    const months = completedWithdrawalsByMonth(
      [entry({ category: "withdrawal", amountMinor: 40_000, occurredOn: "2026-03-10" }), entry({ category: "withdrawal", amountMinor: 1, withdrawal: { status: "pending" } })],
      { from: "2026-02-01", to: "2026-03-31" },
      "2026-03-31",
    );
    assert.deepEqual(months, [{ month: "2026-02", amountMinor: 0 }, { month: "2026-03", amountMinor: 40_000 }]);
  });

  it("become unallocated once completed, allocated once an allocation references them, and never double-count", () => {
    const completed = entry({ category: "withdrawal", amountMinor: 40_000 });
    const pending = entry({ category: "withdrawal", amountMinor: 5_000, withdrawal: { status: "pending" } });
    const cancelled = entry({ category: "withdrawal", amountMinor: 9_000, withdrawal: { status: "cancelled" } });
    const open = allocationState([completed, pending, cancelled], []);
    assert.deepEqual(open.unallocated.map((e) => e.id), [completed.id]);
    assert.deepEqual(open.awaiting.map((e) => e.id), [pending.id]);

    const allocation: PayoutAllocation = {
      payoutId: completed.id, currency: "USD", payoutAmountMinor: 40_000, mode: "percent", notes: "",
      lines: [
        { key: "savings", label: "Savings", custom: false, bps: 7500, amountMinor: 30_000 },
        { key: "taxes", label: "Taxes", custom: false, bps: 2500, amountMinor: 10_000 },
      ],
      allocatedAt: "", updatedAt: "", revision: 1,
    };
    const done = allocationState([completed, pending, cancelled], [allocation]);
    assert.equal(done.unallocated.length, 0);
    assert.equal(done.allocated.length, 1);
    assert.equal(allocationTotals(done.allocated).totalMinor, 40_000, "the money exists once, however many screens show it");
    assert.equal(allocationState([], [allocation]).orphaned.length, 1);
  });

  it("protect an allocated withdrawal's money and status but not its words", () => {
    const existing = entry({ category: "withdrawal", amountMinor: 40_000 });
    const draft = { category: "withdrawal" as const, direction: "transfer" as const, occurredOn: existing.occurredOn, amountMinor: 40_000, description: "Renamed", notes: "", evaluationId: null, payout: null, withdrawal: { status: "completed" as const } };
    assert.equal(allocatedPayoutEditRefusal(existing, draft), null);
    assert.match(allocatedPayoutEditRefusal(existing, { ...draft, amountMinor: 39_999 })!, /amount/);
    assert.match(allocatedPayoutEditRefusal(existing, { ...draft, withdrawal: { status: "pending" } })!, /status/);
  });

  it("leave payouts and evaluations exactly as they were", () => {
    const funded = summarize([entry({ category: "payout", amountMinor: 100_000 }), entry({ category: "reset", amountMinor: 7_500 })]);
    assert.deepEqual([funded.payoutsMinor, funded.moneyInMinor, funded.netMinor], [100_000, 100_000, 92_500]);
    const received = entry({ category: "payout", amountMinor: 100_000 });
    assert.deepEqual(allocationState([received], []).unallocated.map((e) => e.id), [received.id]);
  });
});

/* ─────────────────────────────────────────────── personal deposits ───── */

describe("a deposit", () => {
  const personal = account({ capitalKind: "cash", category: "cash", propFirm: null, phase: null });
  const valid = { category: "deposit", occurredOn: "2026-10-01", amount: "25000", description: "", notes: "" };

  it("is personal-only, a transfer, and never allocatable", () => {
    assert.equal(directionOf("deposit"), "transfer");
    assert.ok(categoriesFor("cash").includes("deposit"));
    assert.ok(transactionCategoriesFor("cash").includes("deposit"));
    assert.ok(!categoriesFor("funded").includes("deposit"));
    assert.ok(!categoriesFor("evaluation").includes("deposit"));
    assert.equal(isAllocatableSource(entry({ category: "deposit", amountMinor: 2_500_000 })), false);
  });

  it("validates on a personal account, with no status and no payout or withdrawal details", () => {
    const result = validateEntryInput(valid, personal);
    assert.ok(result.ok);
    assert.deepEqual(
      [result.draft.category, result.draft.direction, result.draft.amountMinor, result.draft.payout, result.draft.withdrawal, result.draft.description],
      ["deposit", "transfer", 2_500_000, null, null, "Deposit"],
    );
  });

  it("is refused on a funded or an evaluation account", () => {
    for (const kind of ["funded", "evaluation"] as const) {
      const result = validateEntryInput(valid, account({ capitalKind: kind }));
      assert.equal(result.ok, false);
      assert.ok(!result.ok && result.errors.category);
    }
  });

  it("keeps refunds and other income on a personal account, and neither is allocatable", () => {
    for (const category of ["refund", "other_income"] as const) {
      assert.ok(categoriesFor("cash").includes(category));
      assert.equal(isAllocatableSource(entry({ category, amountMinor: 5_000 })), false);
    }
  });
});

describe("a personal account's cash flow", () => {
  /* The deterministic QA state: one deposit, one expense, one completed and one pending withdrawal. */
  const qa = () => [
    entry({ category: "deposit", amountMinor: 2_500_000, occurredOn: "2026-10-01" }),
    entry({ category: "platform_data", amountMinor: 4_900, occurredOn: "2026-10-01" }),
    entry({ category: "withdrawal", amountMinor: 125_000, occurredOn: "2026-09-12" }),
    entry({ category: "withdrawal", amountMinor: 30_000, occurredOn: "2026-10-01", withdrawal: { status: "pending" } }),
  ];

  it("is 1,250 withdrawn less 25,000 deposited less 49 of expenses: -23,799, with the pending 300 left out", () => {
    const f = personalCashFlow(qa());
    assert.equal(f.depositedMinor, 2_500_000);
    assert.equal(f.withdrawnMinor, 125_000);
    assert.equal(f.expensesMinor, 4_900);
    assert.equal(f.pendingWithdrawalMinor, 30_000);
    assert.equal(f.pendingWithdrawalCount, 1);
    assert.equal(f.creditsMinor, 0);
    assert.equal(f.netMinor, -2_379_900);
  });

  it("counts deposits only as Deposited, completed withdrawals only as Withdrawn, and costs only as Expenses", () => {
    const f = personalCashFlow([
      ...qa(),
      entry({ category: "withdrawal", amountMinor: 70_000, withdrawal: { status: "cancelled" } }),
      entry({ category: "refund", amountMinor: 2_000 }),
      entry({ category: "other_income", amountMinor: 3_000 }),
    ]);
    assert.equal(f.depositedMinor, 2_500_000, "no refund or income is a deposit");
    assert.equal(f.withdrawnMinor, 125_000, "no pending, cancelled, refund or income is withdrawn");
    assert.equal(f.expensesMinor, 4_900, "a deposit is never an expense");
    assert.equal(f.expensesByCategory.platform_data, 4_900);
    assert.deepEqual([f.refundsMinor, f.otherIncomeMinor, f.creditsMinor], [2_000, 3_000, 5_000]);
  });

  it("adds refunds and other income to net cash flow, as money back to the trader, and says so separately", () => {
    const f = personalCashFlow([...qa(), entry({ category: "refund", amountMinor: 2_000 }), entry({ category: "other_income", amountMinor: 3_000 })]);
    assert.equal(f.netMinor, -2_379_900 + 5_000);
  });

  it("sums month by month to the same net, and draws a deposit below zero, never as income", () => {
    const months = personalCashFlowByMonth(qa(), { from: "2026-09-01", to: "2026-10-31" }, "2026-10-01");
    assert.deepEqual(months.map((m) => m.month), ["2026-09", "2026-10"]);
    assert.deepEqual(
      months.map((m) => [m.depositedMinor, m.withdrawnMinor, m.expensesMinor, m.netMinor, m.cumulativeMinor]),
      [[0, 125_000, 0, 125_000, 125_000], [2_500_000, 0, 4_900, -2_504_900, -2_379_900]],
    );
    assert.equal(months.at(-1)!.cumulativeMinor, personalCashFlow(qa()).netMinor);
  });

  it("is counted only in the account's currency: a mismatched record is set aside before it is summed", () => {
    const { counted, mismatched } = partitionByCurrency([...qa(), entry({ category: "deposit", amountMinor: 1_000_000, currency: "EUR" })], "USD");
    assert.equal(mismatched.length, 1);
    assert.equal(personalCashFlow(counted).depositedMinor, 2_500_000);
  });

  it("refuses a total outside the safe integer range rather than returning a wrong number", () => {
    const huge = Number.MAX_SAFE_INTEGER - 10;
    assert.throws(() => personalCashFlow([entry({ category: "deposit", amountMinor: huge }), entry({ category: "deposit", amountMinor: huge })]), /safe integer/);
    assert.throws(() => personalCashFlow([entry({ category: "deposit", amountMinor: huge }), entry({ category: "platform_data", amountMinor: huge })]), /safe integer/);
  });
});

describe("adding deposits changes nothing for funded and evaluation accounts", () => {
  const funded = () => [
    entry({ category: "activation", amountMinor: 14_900, occurredOn: "2026-06-05" }),
    entry({ category: "platform_data", amountMinor: 1_500, occurredOn: "2026-07-02" }),
    entry({ category: "payout", amountMinor: 90_000, occurredOn: "2026-07-10" }),
    entry({ category: "payout", amountMinor: 60_000, occurredOn: "2026-09-28", payout: { grossMinor: null, splitBps: null, status: "pending" } }),
    entry({ category: "refund", amountMinor: 5_000, occurredOn: "2026-08-25" }),
  ];
  const evaluation = () => [
    entry({ category: "evaluation", amountMinor: 9_700, occurredOn: "2026-08-01", evaluationId: "ev1" }),
    entry({ category: "reset", amountMinor: 7_500, occurredOn: "2026-08-14", evaluationId: "ev1" }),
    entry({ category: "refund", amountMinor: 2_000, occurredOn: "2026-08-20" }),
  ];
  const period = { from: "2026-06-01", to: "2026-09-30" };
  /* A deposit can never be stored on these accounts; if one somehow were, no figure may move. */
  const stray = () => entry({ category: "deposit", amountMinor: 2_500_000, occurredOn: "2026-07-15" });

  it("keeps a funded account's summary, cash flow and break-even exactly as they were", () => {
    const s = summarize(funded());
    assert.deepEqual([s.spentMinor, s.payoutsMinor, s.refundsMinor, s.moneyInMinor, s.netMinor, s.pendingPayoutsMinor], [16_400, 90_000, 5_000, 95_000, 78_600, 60_000]);
    const flow = cashFlowByMonth(funded(), period, "2026-09-30");
    assert.deepEqual(flow.map((m) => [m.inMinor, m.outMinor, m.cumulativeMinor]), [[0, 14_900, -14_900], [90_000, 1_500, 73_600], [5_000, 0, 78_600], [0, 0, 78_600]]);
    const even = breakEven(funded(), { state: "none" });
    assert.deepEqual([even.investedMinor, even.recoveredMinor, even.surplusMinor], [16_400, 95_000, 78_600]);

    const withStray = [...funded(), stray()];
    assert.deepEqual(summarize(withStray), { ...summarize(funded()), entryCount: 6 });
    assert.deepEqual(cashFlowByMonth(withStray, period, "2026-09-30"), flow);
    assert.deepEqual(breakEven(withStray, { state: "none" }), even);
  });

  it("keeps an evaluation account's summary, cash flow and break-even exactly as they were", () => {
    const s = summarize(evaluation());
    assert.deepEqual([s.spentMinor, s.moneyInMinor, s.netMinor], [17_200, 2_000, -15_200]);
    const flow = cashFlowByMonth(evaluation(), period, "2026-09-30");
    assert.deepEqual(flow.map((m) => m.cumulativeMinor), [0, 0, -15_200, -15_200]);
    const even = breakEven(evaluation(), { state: "none" });
    assert.deepEqual([even.investedMinor, even.recoveredMinor, even.remainingMinor], [17_200, 2_000, 15_200]);

    const withStray = [...evaluation(), stray()];
    assert.deepEqual(summarize(withStray), { ...summarize(evaluation()), entryCount: 4 });
    assert.deepEqual(cashFlowByMonth(withStray, period, "2026-09-30"), flow);
    assert.deepEqual(breakEven(withStray, { state: "none" }), even);
  });

  it("never lets a deposit become something to allocate", () => {
    const state = allocationState([entry({ category: "deposit", amountMinor: 2_500_000 }), entry({ category: "refund", amountMinor: 2_000 }), entry({ category: "other_income", amountMinor: 3_000 })], []);
    assert.deepEqual([state.unallocated.length, state.awaiting.length, state.allocated.length], [0, 0, 0]);
  });
});


/* ───────────────────────────── allocation: blank rows mean zero, as the editor shows ───── */

describe("an allocation with blank rows", () => {
  /* The bug found in Chrome: 50 / 50 with Taxes and Trading tools left blank showed "Total 100%, balanced", then was refused. */
  const rows = (values: string[]) => ["personal_income", "savings", "taxes", "trading_tools"].map((key, i) => ({ key, label: "", percent: values[i], amount: values[i] }));

  it("saves 50 / 50 with two blank percentage rows, storing only the two real lines", () => {
    const result = validateAllocation({ payoutMinor: 20_000, currency: "USD", mode: "percent", lines: rows(["50", "50", "", "  "]) });
    assert.ok(result.ok);
    assert.deepEqual(result.lines.map((l) => [l.key, l.bps, l.amountMinor]), [["personal_income", 5_000, 10_000], ["savings", 5_000, 10_000]]);
  });

  it("treats blank amount rows the same way", () => {
    const result = validateAllocation({ payoutMinor: 20_000, currency: "USD", mode: "amount", lines: rows(["150", "50", "", ""]) });
    assert.ok(result.ok);
    assert.deepEqual(result.lines.map((l) => l.amountMinor), [15_000, 5_000]);
  });

  it("still refuses what is actually wrong: malformed text, over 100%, or blanks that leave it short", () => {
    const malformed = validateAllocation({ payoutMinor: 20_000, currency: "USD", mode: "percent", lines: rows(["50", "50", "abc", ""]) });
    assert.ok(!malformed.ok && malformed.lineErrors[2]);
    const negative = validateAllocation({ payoutMinor: 20_000, currency: "USD", mode: "percent", lines: rows(["150", "-50", "", ""]) });
    assert.ok(!negative.ok && negative.lineErrors[1]);
    const short = validateAllocation({ payoutMinor: 20_000, currency: "USD", mode: "percent", lines: rows(["50", "", "", ""]) });
    assert.ok(!short.ok && /add up to 50%/.test(short.message ?? ""));
    const allBlank = validateAllocation({ payoutMinor: 20_000, currency: "USD", mode: "percent", lines: rows(["", "", "", ""]) });
    assert.equal(allBlank.ok, false, "nothing entered is never a balanced allocation");
  });

  it("saves a default plan with blank rows the same way", () => {
    const plan = validatePlan(rows(["60", "40", "", ""]));
    assert.ok(plan.ok);
    assert.deepEqual(plan.lines.map((l) => l.bps), [6_000, 4_000]);
  });
});
