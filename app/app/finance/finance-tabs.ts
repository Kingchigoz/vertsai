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

/* ───────────────────────────────────────────── the persistent workspace ───── */

/**
 * A Finance URL: the tab's path, the selected account, and the period when it is not the
 * default. Built in one place for the server pages and the persistent workspace shell, so a
 * link drawn in the browser and one drawn on the server can never disagree.
 */
export function financeHref(
  tab: FinanceTab,
  next: { account: string; period: string; extra?: Record<string, string> },
): string {
  const query = new URLSearchParams();
  query.set("account", next.account);
  if (next.period !== "this-year") query.set("period", next.period);
  for (const [key, value] of Object.entries(next.extra ?? {})) query.set(key, value);
  return `${FINANCE_TABS.find((t) => t.id === tab)!.path}?${query.toString()}`;
}

/** The tab a Finance path is, or null for a path that is not one of the tabs. */
export function tabFromPath(pathname: string): FinanceTab | null {
  const path = pathname.replace(/\/+$/u, "");
  return FINANCE_TABS.find((t) => t.path === path)?.id ?? null;
}

/** What the workspace heading says, by tab and by kind of account. */
const HEADINGS: Record<FinanceTab, Record<CapitalKind, { title: string; description: string }>> = {
  overview: {
    funded: { title: "Your trading finances", description: "What this account costs, what it pays out, and the business behind your trading." },
    evaluation: { title: "Your trading finances", description: "What this challenge costs, and how each attempt ends." },
    cash: { title: "Your trading finances", description: "The money you put into this account, what you take out of it, and what trading on it costs." },
  },
  transactions: {
    evaluation: { title: "Transactions", description: "Every evaluation fee, reset, activation, tool and refund recorded for this account." },
    funded: { title: "Transactions", description: "Every payout, cost and refund recorded for this account." },
    cash: { title: "Transactions", description: "Every deposit, withdrawal, expense and credit recorded for this account." },
  },
  payouts: {
    evaluation: { title: "Payouts", description: "What the firm has paid you from this account, and what is still on its way." },
    funded: { title: "Payouts", description: "What the firm has paid you from this account, and what is still on its way." },
    cash: { title: "Payouts", description: "What the firm has paid you from this account, and what is still on its way." },
  },
  withdrawals: {
    evaluation: { title: "Withdrawals", description: "Money you take out of this account, and where it goes next." },
    funded: { title: "Withdrawals", description: "Money you take out of this account, and where it goes next." },
    cash: { title: "Withdrawals", description: "Money you take out of this account, and where it goes next." },
  },
  evaluations: {
    evaluation: { title: "Evaluations", description: "What each challenge on this account cost, and how it ended." },
    funded: { title: "Evaluations", description: "What each challenge on this account cost, and how it ended." },
    cash: { title: "Evaluations", description: "What each challenge on this account cost, and how it ended." },
  },
  allocation: {
    evaluation: { title: "Allocation", description: "Decide where each payout goes: income, savings, taxes and your next evaluations." },
    funded: { title: "Allocation", description: "Decide where each payout goes: income, savings, taxes and your next evaluations." },
    cash: { title: "Allocation", description: "Decide where each withdrawal goes, by your own plan." },
  },
};

export function financeHeading(tab: FinanceTab, kind: CapitalKind): { title: string; description: string } {
  return HEADINGS[tab][kind];
}

/**
 * Whether the persistent workspace shell is drawn around a Finance screen.
 *
 * Not for a trader with no accounts (each screen then sends them to create one), and not on
 * Overview for a trader who has not started Finance on any account: that Overview is the
 * illustrated first-run, which owns the whole page. Everywhere else, including an account
 * with nothing recorded yet, the shell stays.
 */
export function financeShellShown(input: { hasAccounts: boolean; started: boolean; tab: FinanceTab | null }): boolean {
  if (!input.hasAccounts || input.tab === null) return false;
  return input.started || input.tab !== "overview";
}
