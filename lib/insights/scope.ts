/**
 * Which accounts Insights is reading, from the page's `?account=` parameter: "all", or one of the
 * trader's own account ids. Resolved against the trader's own accounts only, so an id that is not
 * theirs falls back rather than reaching anything.
 *
 * All accounts is the default whenever there is more than one: Insights is about the trader, and
 * most of what it looks for (behaviour, timing, setups) is unitless and holds across every account
 * type. Results are only ever stated in money where the accounts in view share one money basis
 * (lib/insights/dataset); a single-account trader is simply shown their account.
 */

import type { InsightScope } from "./types.ts";

export function resolveInsightScope(requested: string, accounts: readonly { id: string }[]): InsightScope | null {
  if (accounts.length === 0) return null;
  const owned = accounts.find((a) => a.id === requested);
  if (owned) return { kind: "account", accountId: owned.id };
  if (accounts.length === 1) return { kind: "account", accountId: accounts[0]!.id };
  return { kind: "all" };
}

export const scopeParam = (scope: InsightScope) => (scope.kind === "all" ? "all" : scope.accountId);
