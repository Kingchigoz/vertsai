/**
 * The frame Development's loading boundary draws, before anything is read.
 *
 * Development is one screen for every trader — its first-run invitation — and only its header
 * changes with what they have: the account chooser, for a trader with an account. So the frame
 * is that screen, with the chooser's box held when the trader is known to have an account,
 * without it when known to have none, and nothing at all when that is not known
 * (lib/presence's accounts flag decides).
 */
export type DevelopmentEntryFrame = "with-account" | "no-account" | "neutral";

export function developmentEntryFrame(accounts: boolean | null): DevelopmentEntryFrame {
  if (accounts === null) return "neutral";
  return accounts ? "with-account" : "no-account";
}
