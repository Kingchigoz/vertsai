import {
  CAPITAL_KINDS,
  groupByCapitalKind,
  type CapitalKind,
  type TradingAccount,
} from "./accounts.ts";

/**
 * Which accounts a view is currently showing.
 *
 * Every data view in Vertsai — Trades, Calendar, Home, analytics — will carry one of
 * these rather than quietly deciding for itself. "All accounts" is a legitimate scope,
 * but it is explicitly a *multi-segment* scope: resolving it yields the accounts, and
 * the totals type then keeps their money apart. A scope never implies a single number.
 */
export type AccountScope =
  | { kind: "all" }
  | { kind: "capital"; capitalKind: CapitalKind }
  | { kind: "account"; accountId: string };

export const DEFAULT_SCOPE: AccountScope = { kind: "all" };

/** Serialised into preferences and into a query string. */
export function serialiseScope(scope: AccountScope): string {
  switch (scope.kind) {
    case "all":
      return "all";
    case "capital":
      return `capital:${scope.capitalKind}`;
    case "account":
      return `account:${scope.accountId}`;
  }
}

/** Parses untrusted input. Anything unrecognised falls back to "all". */
export function parseScope(value: unknown): AccountScope {
  if (typeof value !== "string" || value === "all") return DEFAULT_SCOPE;

  const [kind, rest] = value.split(":", 2);

  if (kind === "capital" && (CAPITAL_KINDS as readonly string[]).includes(rest ?? "")) {
    return { kind: "capital", capitalKind: rest as CapitalKind };
  }

  // An account id is only ever trusted after it is matched against the caller's own
  // accounts in resolveScope — parsing it here grants nothing.
  if (kind === "account" && rest && /^[A-Za-z0-9_-]{1,64}$/.test(rest)) {
    return { kind: "account", accountId: rest };
  }

  return DEFAULT_SCOPE;
}

/**
 * Turns a scope into the accounts it actually covers.
 *
 * The input list is always the signed-in trader's own accounts, so an account id that
 * does not appear in it simply resolves to nothing — a scope pointing at someone else's
 * account, or at one since deleted, cannot widen what is visible.
 */
export function resolveScope(
  scope: AccountScope,
  accounts: readonly TradingAccount[],
): TradingAccount[] {
  switch (scope.kind) {
    case "all":
      return [...accounts];
    case "capital":
      return accounts.filter((a) => a.capitalKind === scope.capitalKind);
    case "account":
      return accounts.filter((a) => a.id === scope.accountId);
  }
}

/** True when a scope still points at something the trader owns. */
export function isScopeValid(
  scope: AccountScope,
  accounts: readonly TradingAccount[],
): boolean {
  return scope.kind !== "account" || accounts.some((a) => a.id === scope.accountId);
}

export function scopeLabel(
  scope: AccountScope,
  accounts: readonly TradingAccount[],
): string {
  switch (scope.kind) {
    case "all":
      return "All accounts";
    case "capital":
      return `${scope.capitalKind[0].toUpperCase()}${scope.capitalKind.slice(1)} accounts`;
    case "account": {
      const account = accounts.find((a) => a.id === scope.accountId);
      return account ? account.name : "All accounts";
    }
  }
}

/**
 * How many distinct kinds of money a scope spans.
 *
 * Anything above one means a view must render segmented figures rather than a single
 * headline number. Views ask this instead of inventing their own rule.
 */
export function segmentsInScope(accounts: readonly TradingAccount[]): CapitalKind[] {
  const grouped = groupByCapitalKind(accounts);
  return CAPITAL_KINDS.filter((kind) => grouped[kind].length > 0);
}

export function scopeMixesCapitalKinds(accounts: readonly TradingAccount[]): boolean {
  return segmentsInScope(accounts).length > 1;
}
