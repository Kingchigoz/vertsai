/* Relative, like lib/trading's own imports, so the node test runner can load this file. */
import type { SetupResult } from "../../../../lib/trading/account-analytics.ts";

/** The most setup rows the Account Detail summary shows. */
export const TOP_SETUPS = 5;

/**
 * Account Detail's Performance by Setup: the top performing setups, best first.
 *
 * Ranked by SIGNED realised net P&L, highest first (ties by name), keeping only setups that
 * actually carry a trade on this account, and cut at five. Nothing past the fifth is summed
 * into an "Other" row: this panel is a top five, not a complete breakdown.
 *
 * Presentation only, and only here. The setup totals it is given stay complete, and the
 * shared rankSetups(), which ranks by magnitude and adds "Other", is left as it is for
 * anything else that uses it.
 */
export function topSetups(rows: readonly SetupResult[], limit = TOP_SETUPS): SetupResult[] {
  if(rows.some(row=>row.netPnlMinor===null))return [];
  return rows
    .filter((row):row is SetupResult&{netPnlMinor:number} => row.trades > 0&&row.netPnlMinor!==null)
    .sort((a, b) => b.netPnlMinor - a.netPnlMinor || a.name.localeCompare(b.name))
    .slice(0, limit);
}
