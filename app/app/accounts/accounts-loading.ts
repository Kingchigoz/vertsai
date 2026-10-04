/**
 * The frame Accounts' loading boundary draws, before anything is read.
 *
 * The boundary stands in for every address under /app/accounts. Only the Accounts list
 * itself has two destinations — the first-run for a trader with no account, the workspace
 * for one with any — and only there does the trader's own presentation hint (lib/presence)
 * decide which is coming:
 *
 * - "first-run": known to have no account. The first-run itself, which is what arrives.
 * - "workspace": known to have accounts. The workspace's own header, with only the tabs,
 *   controls and cards held as placeholders.
 * - "neutral": not known. Nothing that implies either.
 * - "other": an account, its edit form, or anything else under /app/accounts, which keeps
 *   the skeleton it has always had.
 */
export type AccountsEntryFrame = "first-run" | "workspace" | "neutral" | "other";

export function accountsEntryFrame(input: { accounts: boolean | null; pathname: string }): AccountsEntryFrame {
  if (input.pathname.replace(/\/+$/u, "") !== "/app/accounts") return "other";
  if (input.accounts === null) return "neutral";
  return input.accounts ? "workspace" : "first-run";
}
