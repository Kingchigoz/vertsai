/* Relative, like lib/trading's own imports, so the node test runner can load this file. */
import { PROP_PHASE_LABELS, type PropPhase } from "../../../../lib/trading/accounts.ts";

/**
 * The badge under an account's name.
 *
 * A prop account's phase label already says its state — "Evaluation — Active", "Funded —
 * Closed" — so it is the whole label. Appending the account's own Active was how the badge
 * came to read "Evaluation — Active — Active", and "Evaluation — Passed — Active" for a
 * pass. Archiving is carried by the tone, as before; a personal account has no phase and
 * reads Active or Archived.
 */
export function accountStatusBadge(account: { phase?: PropPhase | null; status: "active" | "archived" }): {
  label: string;
  tone: "active" | "archived";
} {
  const tone = account.status === "archived" ? "archived" : "active";
  if (account.phase) return { label: PROP_PHASE_LABELS[account.phase], tone };
  return { label: account.status === "archived" ? "Archived" : "Active", tone };
}
