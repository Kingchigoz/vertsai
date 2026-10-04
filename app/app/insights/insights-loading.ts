/**
 * The frame Insights' loading boundary draws, before anything is read.
 *
 * Insights is one screen for every trader — its first-run invitation — and only its header
 * changes with what they have: the account chooser, for a trader with an account. So the
 * frame is that screen, with the chooser's box held when the trader is known to have an
 * account, without it when known to have none, and nothing at all when that is not known
 * (lib/presence's accounts flag decides).
 */
export type InsightsEntryFrame = "with-account" | "no-account" | "neutral";

export function insightsEntryFrame(accounts: boolean | null): InsightsEntryFrame {
  if (accounts === null) return "neutral";
  return accounts ? "with-account" : "no-account";
}
