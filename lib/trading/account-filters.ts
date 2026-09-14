import { CAPITAL_KINDS, type CapitalKind, type TradingAccount } from "./accounts.ts";
import { MARKETS, isMarket, type Market } from "./markets.ts";

/**
 * Narrowing the account directory.
 *
 * Four questions a trader with twenty accounts actually asks: which account, whose money,
 * which market, and where is it in its life. Every one of them reads a field the account
 * already has — nothing here derives a figure, and nothing here touches performance.
 *
 * Deliberately no date range. Trades happen on a day and are worth filtering by one; an
 * account is a standing thing, and "accounts between March and April" answers nothing.
 */

/**
 * Where an account is in its life, in one word.
 *
 * Two facts underneath: a prop account's phase, and whether any account has been retired.
 * They are orthogonal — archiving is a statement about the present, a phase is a
 * statement about the challenge — so this reports the retirement first and the phase
 * otherwise. A cash account has no phase, so a live one is simply active.
 */
export const ACCOUNT_STATES = ["active", "passed", "failed", "closed"] as const;
export type AccountState = (typeof ACCOUNT_STATES)[number];

export const ACCOUNT_STATE_LABELS: Record<AccountState, string> = {
  active: "Active",
  passed: "Passed",
  failed: "Failed",
  closed: "Closed",
};

/** Null for an archived account: retirement is not one of the four, it is the absence. */
export function accountState(
  account: Pick<TradingAccount, "status" | "phase">,
): AccountState | null {
  if (account.status === "archived") return null;
  if (account.phase === null) return "active";

  switch (account.phase) {
    case "evaluation_active":
    case "funded_active":
      return "active";
    case "evaluation_passed":
      return "passed";
    case "evaluation_failed":
      return "failed";
    case "funded_closed":
      return "closed";
  }
}

export interface AccountFilters {
  /** An account id, or "" for all of them. Never a classification. */
  account: string;
  capital: CapitalKind | "";
  market: Market | "";
  status: AccountState | "";
}

export const NO_ACCOUNT_FILTERS: AccountFilters = {
  account: "",
  capital: "",
  market: "",
  status: "",
};

/**
 * What the URL asked for, once it has been checked against what exists.
 *
 * An account id is resolved against the trader's own accounts, so a hand-typed one that
 * is not theirs narrows to nothing rather than being carried through — and could not
 * reach another trader's account regardless, since the list it is checked against was
 * read beneath their uid.
 */
export function readAccountFilters(
  params: Record<string, string | string[] | undefined>,
  accounts: readonly TradingAccount[],
): AccountFilters {
  const one = (value: string | string[] | undefined): string =>
    typeof value === "string" ? value : Array.isArray(value) ? (value[0] ?? "") : "";

  const account = one(params.account);
  const capital = one(params.capital);
  const market = one(params.market);
  const status = one(params.status);

  return {
    account: accounts.some((candidate) => candidate.id === account) ? account : "",
    capital: (CAPITAL_KINDS as readonly string[]).includes(capital) ? (capital as CapitalKind) : "",
    market: isMarket(market) ? market : "",
    status: (ACCOUNT_STATES as readonly string[]).includes(status) ? (status as AccountState) : "",
  };
}

/**
 * The accounts that satisfy every filter set.
 *
 * All four narrow together: choosing one account and a market it does not trade shows
 * nothing, which is the honest answer rather than quietly dropping whichever filter
 * disagreed.
 */
export function applyAccountFilters(
  accounts: readonly TradingAccount[],
  filters: AccountFilters,
): TradingAccount[] {
  return accounts.filter((account) => {
    if (filters.account && account.id !== filters.account) return false;
    if (filters.capital && account.capitalKind !== filters.capital) return false;
    // An account trades several markets; naming one of them is enough to match.
    if (filters.market && !account.markets.includes(filters.market)) return false;
    if (filters.status && accountState(account) !== filters.status) return false;
    return true;
  });
}

export function hasAnyAccountFilter(filters: AccountFilters): boolean {
  return Boolean(filters.account || filters.capital || filters.market || filters.status);
}

/** Every market, for the picker. Re-exported so the control needs one import. */
export const FILTERABLE_MARKETS = MARKETS;
