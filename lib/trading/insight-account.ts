import type { TradingAccount } from "./accounts.ts";

/**
 * Which account an Insights view is about.
 *
 * ─── Why this is its own module ────────────────────────────────────────────────────
 *
 * Phase 4A's evidence is scoped to exactly one account, so the page has to name one
 * before it can read anything. That choice is made from a query parameter the caller
 * controls, which makes it the page's trust boundary as much as its default: an id that
 * does not belong to this trader must select nothing, and must do so without revealing
 * whether it exists for anybody else.
 *
 * Kept pure and separate so both halves can be tested without a database — the fallback
 * because it decides what a trader sees on arrival, and the resolution because it is the
 * thing standing between one trader's evidence and another's.
 */

/** The accounts a trader is still trading, in the order they were given. */
export function activeAccounts(
  accounts: readonly TradingAccount[],
): TradingAccount[] {
  return accounts.filter((account) => account.status === "active");
}

/**
 * The account to show, from what the URL asked for and what the trader owns.
 *
 * ─── Resolution, not lookup ────────────────────────────────────────────────────────
 *
 * The requested id is matched against accounts already read from beneath this uid, so
 * there is no query to aim at another trader's data and nothing to leak by timing: an id
 * belonging to somebody else and an id belonging to nobody take the same path and produce
 * the same page. Archived accounts are not selectable either — their history is real, but
 * offering one in a picker that does not list it would be a state the trader cannot see
 * how to leave.
 *
 * ─── The fallback ──────────────────────────────────────────────────────────────────
 *
 * The first active account in the order given. listAccounts sorts by createdAt, so that
 * is the oldest account still being traded — stable across reloads, free, and needing no
 * second query and nothing remembered about the trader between visits.
 */
export function resolveInsightsAccount(
  accounts: readonly TradingAccount[],
  requested: unknown,
): TradingAccount | null {
  const active = activeAccounts(accounts);

  if (typeof requested === "string" && requested !== "") {
    const asked = active.find((account) => account.id === requested);
    if (asked) return asked;
  }

  return active[0] ?? null;
}
