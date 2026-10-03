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
 * What the persistent workspace draws around a Finance screen, decided once from what the
 * layout read.
 *
 * - "hero": the illustrated first-run owns the whole page. For a trader with no accounts on
 *   every Finance address (it sends them to create one), and on Overview for a trader who has
 *   not started Finance on any account. The workspace draws it itself, so moving between
 *   accounts or tabs never takes it down and puts the same picture back.
 * - "shell": the heading, selectors and tabs, with the screen inside. Everywhere else,
 *   including an account with nothing recorded yet.
 * - "bare": an address that is not one of the tabs; the screen draws itself.
 */
export type FinanceComposition = "hero" | "shell" | "bare";

export function financeComposition(input: { hasAccounts: boolean; started: boolean; tab: FinanceTab | null }): FinanceComposition {
  if (input.tab === null) return "bare";
  if (!input.hasAccounts) return "hero";
  return !input.started && input.tab === "overview" ? "hero" : "shell";
}

/**
 * The frame Finance's entry loading screen draws, from what the trader's own pages last
 * established (lib/presence) — the same decision as financeComposition, made before anything
 * is read, and neutral wherever a fact it needs is not known.
 *
 * - "hero": no accounts. The first-run itself, exactly as it will arrive.
 * - "hero-pending": accounts but no Finance yet, on Overview. The first-run, with the account
 *   chooser and the one action held until the account they belong to is known.
 * - "shell": the workspace's skeleton under the mountain.
 * - "neutral": the page's own ground and nothing on it. Implies nothing about the trader.
 */
export type FinanceEntryFrame = "hero" | "hero-pending" | "shell" | "neutral";

export function financeEntryFrame(input: { accounts: boolean | null; finance: boolean | null; tab: FinanceTab | null }): FinanceEntryFrame {
  if (input.tab === null || input.accounts === null) return "neutral";
  if (!input.accounts) return "hero";
  /* Every tab but Overview is the shell for any trader with an account, started or not. */
  if (input.tab !== "overview") return "shell";
  if (input.finance === null) return "neutral";
  return input.finance ? "shell" : "hero-pending";
}

/** The first thing to record on an account with nothing yet, and a second way in where there is one. */
export interface FirstAction {
  label: string;
  href: string;
  secondary: { label: string; href: string } | null;
}

/**
 * By kind of account. `href` builds a Finance URL for this account and period, so the server
 * page and the workspace drawing the same screen in the browser can never point elsewhere.
 * from=overview: cancelling the dialog these open comes back to Overview, not to the tab.
 */
export function firstAction(kind: CapitalKind, href: (tab: FinanceTab, extra: Record<string, string>) => string): FirstAction {
  const add = (tab: FinanceTab, what: string) => href(tab, { add: what, from: "overview" });
  const cost = { label: "Record a cost", href: add("transactions", "transaction") };
  switch (kind) {
    case "evaluation":
      return { label: "Add evaluation", href: add("evaluations", "evaluation"), secondary: cost };
    case "funded":
      return { label: "Add payout", href: add("payouts", "payout"), secondary: cost };
    case "cash":
      /* A personal account usually starts with the money put into it. */
      return { label: "Add deposit", href: add("transactions", "deposit"), secondary: { label: "Add withdrawal", href: add("withdrawals", "withdrawal") } };
  }
}
