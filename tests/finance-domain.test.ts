import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { TradingAccount } from "../lib/trading/accounts.ts";
import {
  categoriesFor,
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
  evaluationSummary,
  linkedAcquisition,
  partitionByCurrency,
  payoutSummary,
  summarize,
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
  const income = ["payout", "refund", "other_income"].includes(overrides.category);
  return {
    id: `e${++seq}`, direction: income ? "in" : "out", occurredOn: "2026-03-10", currency: "USD",
    description: "", notes: "", evaluationId: null,
    payout: overrides.category === "payout" ? { grossMinor: null, splitBps: null, status: "received" } : null,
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
    const same = { category: "payout" as const, direction: "in" as const, occurredOn: "2026-04-02", amountMinor: 100_000, description: "Renamed", notes: "x", evaluationId: null, payout: payout.payout };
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
