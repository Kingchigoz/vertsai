/* Relative, like lib/trading's own imports, so the node test runner can load this file. */
import type { CapitalKind } from "../../../lib/trading/accounts.ts";

export const FINANCE_TABS = [
  { id: "overview", label: "Overview", path: "/app/finance" },
  { id: "transactions", label: "Transactions", path: "/app/finance/transactions" },
  { id: "payouts", label: "Payouts", path: "/app/finance/payouts" },
  { id: "withdrawals", label: "Withdrawals", path: "/app/finance/withdrawals" },
  { id: "evaluations", label: "Evaluations", path: "/app/finance/evaluations" },
  { id: "allocation", label: "Allocation", path: "/app/finance/allocation" },
] as const;

export type FinanceTab = (typeof FINANCE_TABS)[number]["id"];

/**
 * The Finance tabs each kind of account has, in the order they are shown.
 *
 * An evaluation is a challenge: what it cost, and how each attempt ended. It keeps Payouts
 * and Allocation as visible destinations that explain they belong to the funded account it
 * leads to; it never records a payout or an allocation itself. A funded account is already
 * funded — its evaluation belongs to the evaluation account it came from — and is where
 * payouts arrive and are allocated. A personal account is the trader's own capital: no
 * evaluations and no prop-firm payouts, but withdrawals, which it allocates the same way.
 */
const TABS_BY_KIND: Record<CapitalKind, readonly FinanceTab[]> = {
  evaluation: ["overview", "transactions", "evaluations", "payouts", "allocation"],
  funded: ["overview", "transactions", "payouts", "allocation"],
  cash: ["overview", "transactions", "withdrawals", "allocation"],
};

export function tabsFor(kind: CapitalKind): readonly FinanceTab[] {
  return TABS_BY_KIND[kind];
}

export function hasTab(kind: CapitalKind, tab: FinanceTab): boolean {
  return TABS_BY_KIND[kind].includes(tab);
}

/** Where the account selector lands: the same tab if the next account has it, else Overview. */
export function tabAfterSwitch(current: FinanceTab, nextKind: CapitalKind): FinanceTab {
  return hasTab(nextKind, current) ? current : "overview";
}

/**
 * What Overview shows.
 *
 * The illustrated first-run is for a trader who has not started using Finance at all — no
 * record on any account. Once any account has a record, an account with none is simply an
 * empty account, shown inside the workspace with its own first action, never the first-run.
 */
export type OverviewMode = "first-run" | "empty-account" | "workspace";

export function overviewMode(input: { accountHasRecords: boolean; anyAccountHasRecords: boolean }): OverviewMode {
  if (input.accountHasRecords) return "workspace";
  return input.anyAccountHasRecords ? "empty-account" : "first-run";
}
