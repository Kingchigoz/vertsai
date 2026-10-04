/**
 * The frame Trades' loading boundary draws, before anything is read.
 *
 * The boundary stands in for every address under /app/trades that has no loading screen of
 * its own. Only the Trades list itself depends on whether the trader has an account:
 *
 * - "no-account": known to have none. The page's own header (no actions) and its "no
 *   accounts yet" block, which is exactly what arrives.
 * - "workspace": known to have accounts. The page's own header with its two actions; below
 *   it nothing, because the filters (which list the trader's accounts) and the trades — or
 *   the trader's first-trade prompt — are only known once read.
 * - "neutral": not known. The page's own header, which is the same whatever the trader has,
 *   without the actions, which are not.
 * - "other": a trade, its edit form or the importer, which keep the skeleton they always had.
 */
export type TradesEntryFrame = "no-account" | "workspace" | "neutral" | "other";

/**
 * Add trade's address for the account the list is filtered to.
 *
 * The page passes its own checked filter. Its loading screen has not checked anything yet, so it
 * passes the account the address asks for — exactly as given, encoded — and the New Trade page
 * makes the same check the list would have: the requested account when it is one of the
 * trader's active accounts, otherwise their first. Either way the trader lands with the same
 * account chosen; the loading screen never drops, replaces or vouches for the filter.
 */
export function newTradeHref(account: string | null | undefined): string {
  return account ? `/app/trades/new?account=${encodeURIComponent(account)}` : "/app/trades/new";
}

export function tradesEntryFrame(input: { accounts: boolean | null; pathname: string }): TradesEntryFrame {
  if (input.pathname.replace(/\/+$/u, "") !== "/app/trades") return "other";
  if (input.accounts === null) return "neutral";
  return input.accounts ? "workspace" : "no-account";
}
