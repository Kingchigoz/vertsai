import type { TradingAccount } from "./accounts.ts";
import {
  ACQUISITION_CATEGORIES,
  COST_CATEGORIES,
  isAcquisitionCategory,
  isAllocatableSource,
  isCompletedWithdrawal,
  isReceivedPayout,
  type CostCategory,
  type Evaluation,
  type FinanceEntry,
} from "./finance.ts";
import { inPeriod, monthsBetween, type FinancePeriod } from "./finance-period.ts";
import { allocationReconciles, type PayoutAllocation } from "./payout-allocation.ts";

/**
 * Every Finance figure, defined once.
 *
 *   Total Spent     the account's own outflows (every cost category) in the period.
 *   Total Payouts   the trader's share of payouts with status Received in the period.
 *                   Pending and rejected payouts are not income.
 *   Money In        Total Payouts + refunds + other income.
 *   Net Result      Money In − Total Spent.
 *   ROI             Net Result ÷ Total Spent. Unavailable when nothing was spent.
 *
 * Break-even is the one figure that is all-time and may, for a funded account, include
 * the acquisition cost of its explicitly linked source evaluation. That attribution is
 * returned as its own labelled component; it is never added to Total Spent or to any
 * ledger total, because it is not a new expense.
 *
 * Every function takes one account's entries. Entries in another currency are counted
 * nowhere and reported by `partitionByCurrency`, so a total can never mix units.
 */

function add(a: number, b: number): number {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) throw new Error("Finance total is outside the safe integer range.");
  return sum;
}

export function partitionByCurrency<T extends { currency: string }>(
  records: readonly T[],
  currency: string,
): { counted: T[]; mismatched: T[] } {
  const counted: T[] = [];
  const mismatched: T[] = [];
  for (const record of records) (record.currency === currency ? counted : mismatched).push(record);
  return { counted, mismatched };
}

export function entriesInPeriod(entries: readonly FinanceEntry[], period: Pick<FinancePeriod, "from" | "to">): FinanceEntry[] {
  return entries.filter((entry) => inPeriod(entry.occurredOn, period));
}

export interface FinanceSummary {
  spentMinor: number;
  spentByCategory: Record<CostCategory, number>;
  payoutsMinor: number;
  refundsMinor: number;
  otherIncomeMinor: number;
  moneyInMinor: number;
  netMinor: number;
  /** Net ÷ spent as a ratio (1.5 is +150%). Null when nothing was spent. */
  roi: number | null;
  pendingPayoutsMinor: number;
  pendingPayoutCount: number;
  entryCount: number;
}

export function summarize(entries: readonly FinanceEntry[]): FinanceSummary {
  const spentByCategory = Object.fromEntries(COST_CATEGORIES.map((c) => [c, 0])) as Record<CostCategory, number>;
  let spent = 0;
  let payouts = 0;
  let refunds = 0;
  let otherIncome = 0;
  let pending = 0;
  let pendingCount = 0;

  for (const entry of entries) {
    /* A deposit or withdrawal is the trader's own capital moving: neither money in nor money out. */
    if (entry.direction === "transfer") continue;
    if (entry.direction === "out") {
      spent = add(spent, entry.amountMinor);
      const category = entry.category as CostCategory;
      spentByCategory[category] = add(spentByCategory[category], entry.amountMinor);
    } else if (entry.category === "payout") {
      if (isReceivedPayout(entry)) payouts = add(payouts, entry.amountMinor);
      else if (entry.payout?.status === "pending") {
        pending = add(pending, entry.amountMinor);
        pendingCount += 1;
      }
    } else if (entry.category === "refund") {
      refunds = add(refunds, entry.amountMinor);
    } else {
      otherIncome = add(otherIncome, entry.amountMinor);
    }
  }

  const moneyIn = add(add(payouts, refunds), otherIncome);
  const net = moneyIn - spent;
  return {
    spentMinor: spent,
    spentByCategory,
    payoutsMinor: payouts,
    refundsMinor: refunds,
    otherIncomeMinor: otherIncome,
    moneyInMinor: moneyIn,
    netMinor: net,
    roi: spent > 0 ? net / spent : null,
    pendingPayoutsMinor: pending,
    pendingPayoutCount: pendingCount,
    entryCount: entries.length,
  };
}

/** Counts toward Money In: a received payout, a refund or other income. Never pending. */
export function countsAsMoneyIn(entry: FinanceEntry): boolean {
  if (entry.direction !== "in") return false;
  return entry.category !== "payout" || isReceivedPayout(entry);
}

export interface CashFlowMonth {
  month: string;
  inMinor: number;
  outMinor: number;
  netMinor: number;
  /** Running net from the first month shown. */
  cumulativeMinor: number;
}

/**
 * Month by month, for the period. An open-ended period starts at the first entry and
 * ends today. Months with nothing in them are real zeros, not gaps to be drawn over.
 */
export function cashFlowByMonth(
  entries: readonly FinanceEntry[],
  period: Pick<FinancePeriod, "from" | "to">,
  today: string,
): CashFlowMonth[] {
  const dated = entries.map((e) => e.occurredOn).sort();
  const from = period.from ?? dated[0];
  const to = period.to ?? today;
  if (!from || !to || from > to) return [];

  const months = monthsBetween(from, to);
  const byMonth = new Map(months.map((m) => [m, { inMinor: 0, outMinor: 0 }]));
  for (const entry of entries) {
    const bucket = byMonth.get(entry.occurredOn.slice(0, 7));
    if (!bucket) continue;
    if (entry.direction === "out") bucket.outMinor = add(bucket.outMinor, entry.amountMinor);
    else if (countsAsMoneyIn(entry)) bucket.inMinor = add(bucket.inMinor, entry.amountMinor);
  }

  let running = 0;
  return months.map((month) => {
    const { inMinor, outMinor } = byMonth.get(month)!;
    const netMinor = inMinor - outMinor;
    running += netMinor;
    return { month, inMinor, outMinor, netMinor, cumulativeMinor: running };
  });
}

/* ──────────────────────────────────────────────────────────────── payouts ───── */

export interface PayoutSummary {
  receivedCount: number;
  totalMinor: number;
  /** Half-even to the minor unit. Null with no received payouts. */
  averageMinor: number | null;
  largest: FinanceEntry | null;
  latest: FinanceEntry | null;
  pendingCount: number;
  pendingMinor: number;
  rejectedCount: number;
}

function halfEvenDivide(total: number, count: number): number {
  const q = Math.trunc(total / count);
  const r = total - q * count;
  if (r * 2 > count || (r * 2 === count && q % 2 !== 0)) return q + 1;
  return q;
}

export function payoutSummary(entries: readonly FinanceEntry[]): PayoutSummary {
  const payouts = entries.filter((e) => e.category === "payout");
  const received = payouts.filter(isReceivedPayout);
  const total = received.reduce((sum, e) => add(sum, e.amountMinor), 0);
  const byDate = [...received].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt));
  const largest = received.reduce<FinanceEntry | null>((best, e) => (!best || e.amountMinor > best.amountMinor ? e : best), null);
  const pending = payouts.filter((e) => e.payout?.status === "pending");
  return {
    receivedCount: received.length,
    totalMinor: total,
    averageMinor: received.length > 0 ? halfEvenDivide(total, received.length) : null,
    largest,
    latest: byDate[0] ?? null,
    pendingCount: pending.length,
    pendingMinor: pending.reduce((sum, e) => add(sum, e.amountMinor), 0),
    rejectedCount: payouts.filter((e) => e.payout?.status === "rejected").length,
  };
}

/* ──────────────────────────────────────────────────────────── withdrawals ───── */

export interface WithdrawalSummary {
  completedCount: number;
  /** Completed withdrawals only: what actually left the account. */
  totalMinor: number;
  latest: FinanceEntry | null;
  pendingCount: number;
  pendingMinor: number;
  cancelledCount: number;
}

export function withdrawalSummary(entries: readonly FinanceEntry[]): WithdrawalSummary {
  const withdrawals = entries.filter((e) => e.category === "withdrawal");
  const completed = withdrawals.filter(isCompletedWithdrawal);
  const byDate = [...completed].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt));
  const pending = withdrawals.filter((e) => e.withdrawal?.status === "pending");
  return {
    completedCount: completed.length,
    totalMinor: completed.reduce((sum, e) => add(sum, e.amountMinor), 0),
    latest: byDate[0] ?? null,
    pendingCount: pending.length,
    pendingMinor: pending.reduce((sum, e) => add(sum, e.amountMinor), 0),
    cancelledCount: withdrawals.filter((e) => e.withdrawal?.status === "cancelled").length,
  };
}

/* ───────────────────────────────────────────────────── personal cash flow ───── */

/**
 * A personal account's cash flow: the trader's own money, from their side.
 *
 *   Deposited       deposits only. Capital put into the account.
 *   Withdrawn       completed withdrawals only. Pending and cancelled ones are not money
 *                   that has moved, and count nowhere.
 *   Expenses        the cost categories only (platform, data, tools, other costs).
 *   Credits         refunds and other income: money that came back to the trader without
 *                   being a withdrawal. Reported as its own figure, never folded into the
 *                   three above.
 *   Net cash flow   Withdrawn + Credits − Deposited − Expenses.
 *
 * Net cash flow is how much more cash the trader has taken back than they put in and
 * spent; negative while more is in than out. It is not trading P&L and not profit: a
 * deposit sitting in the account, untraded, makes it negative by exactly its amount.
 */
export interface PersonalCashFlow {
  depositedMinor: number;
  depositCount: number;
  withdrawnMinor: number;
  withdrawalCount: number;
  pendingWithdrawalMinor: number;
  pendingWithdrawalCount: number;
  expensesMinor: number;
  expenseCount: number;
  expensesByCategory: Record<CostCategory, number>;
  refundsMinor: number;
  otherIncomeMinor: number;
  creditsMinor: number;
  netMinor: number;
}

function subtract(a: number, b: number): number {
  const difference = a - b;
  if (!Number.isSafeInteger(difference)) throw new Error("Finance total is outside the safe integer range.");
  return difference;
}

export function personalCashFlow(entries: readonly FinanceEntry[]): PersonalCashFlow {
  const expensesByCategory = Object.fromEntries(COST_CATEGORIES.map((c) => [c, 0])) as Record<CostCategory, number>;
  const flow = {
    depositedMinor: 0,
    depositCount: 0,
    withdrawnMinor: 0,
    withdrawalCount: 0,
    pendingWithdrawalMinor: 0,
    pendingWithdrawalCount: 0,
    expensesMinor: 0,
    expenseCount: 0,
    refundsMinor: 0,
    otherIncomeMinor: 0,
  };
  for (const entry of entries) {
    if (entry.category === "deposit") {
      flow.depositedMinor = add(flow.depositedMinor, entry.amountMinor);
      flow.depositCount += 1;
    } else if (entry.category === "withdrawal") {
      if (isCompletedWithdrawal(entry)) {
        flow.withdrawnMinor = add(flow.withdrawnMinor, entry.amountMinor);
        flow.withdrawalCount += 1;
      } else if (entry.withdrawal?.status === "pending") {
        flow.pendingWithdrawalMinor = add(flow.pendingWithdrawalMinor, entry.amountMinor);
        flow.pendingWithdrawalCount += 1;
      }
    } else if (entry.direction === "out") {
      const category = entry.category as CostCategory;
      expensesByCategory[category] = add(expensesByCategory[category], entry.amountMinor);
      flow.expensesMinor = add(flow.expensesMinor, entry.amountMinor);
      flow.expenseCount += 1;
    } else if (entry.category === "refund") {
      flow.refundsMinor = add(flow.refundsMinor, entry.amountMinor);
    } else if (entry.category === "other_income") {
      flow.otherIncomeMinor = add(flow.otherIncomeMinor, entry.amountMinor);
    }
  }
  const creditsMinor = add(flow.refundsMinor, flow.otherIncomeMinor);
  return {
    ...flow,
    expensesByCategory,
    creditsMinor,
    netMinor: subtract(subtract(add(flow.withdrawnMinor, creditsMinor), flow.depositedMinor), flow.expensesMinor),
  };
}

export interface PersonalFlowMonth {
  month: string;
  depositedMinor: number;
  withdrawnMinor: number;
  expensesMinor: number;
  creditsMinor: number;
  /** This month's net cash flow. */
  netMinor: number;
  /** Net cash flow from the first month shown. */
  cumulativeMinor: number;
}

/** personalCashFlow month by month, over the same months cashFlowByMonth would show. */
export function personalCashFlowByMonth(
  entries: readonly FinanceEntry[],
  period: Pick<FinancePeriod, "from" | "to">,
  today: string,
): PersonalFlowMonth[] {
  const from = period.from ?? entries.map((e) => e.occurredOn).sort()[0];
  const to = period.to ?? today;
  if (!from || !to || from > to) return [];
  const byMonth = new Map<string, FinanceEntry[]>(monthsBetween(from, to).map((m) => [m, []]));
  for (const entry of entries) byMonth.get(entry.occurredOn.slice(0, 7))?.push(entry);
  let running = 0;
  return [...byMonth].map(([month, monthEntries]) => {
    const f = personalCashFlow(monthEntries);
    running = add(running, f.netMinor);
    return {
      month,
      depositedMinor: f.depositedMinor,
      withdrawnMinor: f.withdrawnMinor,
      expensesMinor: f.expensesMinor,
      creditsMinor: f.creditsMinor,
      netMinor: f.netMinor,
      cumulativeMinor: running,
    };
  });
}

export interface MonthlyAmount {
  month: string;
  amountMinor: number;
}

export function receivedPayoutsByMonth(
  entries: readonly FinanceEntry[],
  period: Pick<FinancePeriod, "from" | "to">,
  today: string,
): MonthlyAmount[] {
  return monthlyTotals(entries.filter(isReceivedPayout), period, today);
}

/** Completed withdrawals by month: what actually left a personal account. */
export function completedWithdrawalsByMonth(
  entries: readonly FinanceEntry[],
  period: Pick<FinancePeriod, "from" | "to">,
  today: string,
): MonthlyAmount[] {
  return monthlyTotals(entries.filter(isCompletedWithdrawal), period, today);
}

function monthlyTotals(received: readonly FinanceEntry[], period: Pick<FinancePeriod, "from" | "to">, today: string): MonthlyAmount[] {
  const from = period.from ?? received.map((e) => e.occurredOn).sort()[0];
  const to = period.to ?? today;
  if (!from || from > to) return [];
  const months = monthsBetween(from, to);
  const totals = new Map(months.map((m) => [m, 0]));
  for (const entry of received) {
    const key = entry.occurredOn.slice(0, 7);
    if (totals.has(key)) totals.set(key, add(totals.get(key)!, entry.amountMinor));
  }
  return months.map((month) => ({ month, amountMinor: totals.get(month)! }));
}

/* ──────────────────────────────────────────────────────────── evaluations ───── */

export interface EvaluationSummary {
  attempts: number;
  passed: number;
  failed: number;
  active: number;
  /** passed ÷ (passed + failed). Active evaluations have not been decided. */
  passRate: number | null;
  /** Evaluation, reset and activation costs in the period. */
  costMinor: number;
  costByCategory: Record<(typeof ACQUISITION_CATEGORIES)[number], number>;
  averagePerAttemptMinor: number | null;
  /** Funded accounts that name this account as their source evaluation. */
  fundedCount: number;
  averagePerFundedMinor: number | null;
}

/**
 * The evaluations started in the period, and the acquisition costs dated in it.
 * Cost per funded account divides by the funded accounts explicitly linked to this one.
 */
export function evaluationSummary(
  evaluations: readonly Evaluation[],
  periodEntries: readonly FinanceEntry[],
  fundedCount: number,
): EvaluationSummary {
  const passed = evaluations.filter((e) => e.status === "passed").length;
  const failed = evaluations.filter((e) => e.status === "failed").length;
  const active = evaluations.filter((e) => e.status === "active").length;
  const costByCategory = { evaluation: 0, reset: 0, activation: 0 };
  let cost = 0;
  for (const entry of periodEntries) {
    if (entry.direction !== "out" || !isAcquisitionCategory(entry.category)) continue;
    const category = entry.category as keyof typeof costByCategory;
    costByCategory[category] = add(costByCategory[category], entry.amountMinor);
    cost = add(cost, entry.amountMinor);
  }
  return {
    attempts: evaluations.length,
    passed,
    failed,
    active,
    passRate: passed + failed > 0 ? passed / (passed + failed) : null,
    costMinor: cost,
    costByCategory,
    averagePerAttemptMinor: evaluations.length > 0 ? halfEvenDivide(cost, evaluations.length) : null,
    fundedCount,
    averagePerFundedMinor: fundedCount > 0 ? halfEvenDivide(cost, fundedCount) : null,
  };
}

/** Everything the ledger holds for one evaluation: its fee and any linked reset or activation. */
export function evaluationCostMinor(evaluationId: string, entries: readonly FinanceEntry[]): number {
  return entries
    .filter((e) => e.direction === "out" && e.evaluationId === evaluationId)
    .reduce((sum, e) => add(sum, e.amountMinor), 0);
}

/* ────────────────────────────────────────────────────────────── break-even ───── */

/**
 * What a funded account may take from its source evaluation, and why or why not.
 *
 * The relationship is the account's own `sourceAccountId`, re-checked here: the source
 * must be another of the trader's accounts, a prop evaluation, in the same currency.
 * Nothing is inferred from names or firms. `sharedWith` names the other funded accounts
 * that point at the same source, so the screen can say the cost is attributed to each of
 * them without being paid again.
 */
export type LinkedAcquisition =
  | { state: "none" }
  | { state: "excluded"; sourceName: string; reason: string }
  | {
      state: "included";
      sourceAccountId: string;
      sourceName: string;
      acquisitionMinor: number;
      refundsMinor: number;
      sharedWith: string[];
    };

export type SourceCheck =
  | { ok: true; source: TradingAccount }
  | { ok: false; state: "none" }
  | { ok: false; state: "excluded"; sourceName: string; reason: string };

export function checkBreakEvenSource(account: TradingAccount, accounts: readonly TradingAccount[]): SourceCheck {
  if (account.capitalKind !== "funded" || !account.sourceAccountId) return { ok: false, state: "none" };
  if (account.sourceAccountId === account.id) return { ok: false, state: "none" };
  const source = accounts.find((a) => a.id === account.sourceAccountId);
  if (!source) return { ok: false, state: "none" };
  if (source.category !== "prop" || source.capitalKind !== "evaluation") {
    return { ok: false, state: "excluded", sourceName: source.name, reason: "The linked account is not an evaluation." };
  }
  if (source.currency !== account.currency) {
    return {
      ok: false,
      state: "excluded",
      sourceName: source.name,
      reason: `Its costs are in ${source.currency}, and Vertsai never converts currencies.`,
    };
  }
  return { ok: true, source };
}

/** The source's acquisition costs and refunds, from its own ledger. */
export function linkedAcquisition(
  account: TradingAccount,
  source: TradingAccount,
  sourceEntries: readonly FinanceEntry[],
  accounts: readonly TradingAccount[],
): LinkedAcquisition {
  const { counted } = partitionByCurrency(sourceEntries, source.currency);
  let acquisition = 0;
  let refunds = 0;
  for (const entry of counted) {
    if (entry.direction === "out" && isAcquisitionCategory(entry.category)) acquisition = add(acquisition, entry.amountMinor);
    if (entry.category === "refund") refunds = add(refunds, entry.amountMinor);
  }
  return {
    state: "included",
    sourceAccountId: source.id,
    sourceName: source.name,
    acquisitionMinor: acquisition,
    refundsMinor: refunds,
    sharedWith: accounts
      .filter((a) => a.id !== account.id && a.sourceAccountId === source.id && a.capitalKind === "funded")
      .map((a) => a.name),
  };
}

export interface BreakEven {
  ownSpentMinor: number;
  linked: LinkedAcquisition;
  investedMinor: number;
  recoveredMinor: number;
  /** Still to recover. Zero once broken even. */
  remainingMinor: number;
  /** Beyond break-even. Zero until then. */
  surplusMinor: number;
  /** recovered ÷ invested, capped at 1. Null with nothing invested. */
  progress: number | null;
}

/** All-time, never period-bound: you break even on everything you ever put in. */
export function breakEven(allOwnEntries: readonly FinanceEntry[], linked: LinkedAcquisition): BreakEven {
  const own = summarize(allOwnEntries);
  const sourceCost = linked.state === "included" ? linked.acquisitionMinor : 0;
  const sourceRefunds = linked.state === "included" ? linked.refundsMinor : 0;
  const invested = add(own.spentMinor, sourceCost);
  const recovered = add(add(own.payoutsMinor, own.refundsMinor), sourceRefunds);
  return {
    ownSpentMinor: own.spentMinor,
    linked,
    investedMinor: invested,
    recoveredMinor: recovered,
    remainingMinor: Math.max(0, invested - recovered),
    surplusMinor: Math.max(0, recovered - invested),
    progress: invested > 0 ? Math.min(1, recovered / invested) : null,
  };
}

/**
 * The day the account most recently reached break-even and has stayed there: the "since" in
 * "+$3,039.00 past it, since 18 Apr" (Finance header, King approved 2026-10-14). Null while it
 * has not broken even, or with nothing invested.
 *
 * Measured with breakEven itself on everything recorded up to each day, so it can never
 * disagree with the figure beside it. The linked evaluation's acquisition counts from the start.
 */
export function breakEvenSince(allOwnEntries: readonly FinanceEntry[], linked: LinkedAcquisition): string | null {
  const days = [...new Set(allOwnEntries.map((entry) => entry.occurredOn))].sort();
  let since: string | null = null;
  for (const day of days) {
    const even = breakEven(allOwnEntries.filter((entry) => entry.occurredOn <= day), linked);
    const past = even.progress !== null && even.remainingMinor === 0;
    if (past && since === null) since = day;
    if (!past) since = null;
  }
  return since;
}

/* ───────────────────────────────────────────────────────────── allocation ───── */

export interface AllocatedPayout {
  payout: FinanceEntry;
  allocation: PayoutAllocation;
  /** False when the stored lines no longer add up to this payout. Shown, never summed. */
  reconciles: boolean;
}

export interface AllocationState {
  unallocated: FinanceEntry[];
  allocated: AllocatedPayout[];
  /** Pending payouts: visible, not yet allocatable. */
  awaiting: FinanceEntry[];
  /** Allocations whose payout is gone or no longer received. Reported for repair. */
  orphaned: PayoutAllocation[];
}

/** Joins received payouts with their allocations. Nothing is created; this only reads. */
export function allocationState(entries: readonly FinanceEntry[], allocations: readonly PayoutAllocation[]): AllocationState {
  const byPayout = new Map(allocations.map((a) => [a.payoutId, a]));
  /* The money an allocation can split: payouts on a funded account, withdrawals on a personal one. */
  const payouts = entries.filter((e) => e.category === "payout" || e.category === "withdrawal");
  const unallocated: FinanceEntry[] = [];
  const allocated: AllocatedPayout[] = [];
  const awaiting: FinanceEntry[] = [];
  const used = new Set<string>();

  for (const payout of payouts) {
    const allocation = byPayout.get(payout.id);
    if (isAllocatableSource(payout)) {
      if (allocation) {
        used.add(payout.id);
        allocated.push({
          payout,
          allocation,
          reconciles:
            allocation.currency === payout.currency &&
            allocation.payoutAmountMinor === payout.amountMinor &&
            allocationReconciles(allocation.lines, payout.amountMinor),
        });
      } else {
        unallocated.push(payout);
      }
    } else if (payout.payout?.status === "pending" || payout.withdrawal?.status === "pending") {
      awaiting.push(payout);
    }
  }

  const newest = (a: FinanceEntry, b: FinanceEntry) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt);
  unallocated.sort(newest);
  awaiting.sort(newest);
  allocated.sort((a, b) => newest(a.payout, b.payout));
  return { unallocated, allocated, awaiting, orphaned: allocations.filter((a) => !used.has(a.payoutId)) };
}

export interface AllocationTotal {
  key: string;
  label: string;
  amountMinor: number;
  /** Share of everything allocated, as a ratio. */
  share: number;
}

/** Totals by category across reconciled allocations only. */
export function allocationTotals(allocated: readonly AllocatedPayout[]): { totalMinor: number; categories: AllocationTotal[] } {
  const totals = new Map<string, { label: string; amountMinor: number; order: number }>();
  let total = 0;
  let order = 0;
  for (const item of allocated) {
    if (!item.reconciles) continue;
    for (const line of item.allocation.lines) {
      const current = totals.get(line.key) ?? { label: line.label, amountMinor: 0, order: order++ };
      current.amountMinor = add(current.amountMinor, line.amountMinor);
      totals.set(line.key, current);
      total = add(total, line.amountMinor);
    }
  }
  return {
    totalMinor: total,
    categories: [...totals.entries()]
      .sort(([, a], [, b]) => b.amountMinor - a.amountMinor || a.order - b.order)
      .map(([key, value]) => ({ key, label: value.label, amountMinor: value.amountMinor, share: total > 0 ? value.amountMinor / total : 0 })),
  };
}
