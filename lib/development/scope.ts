/**
 * Which accounts a focus follows, and the inputs a trader may choose when starting one by hand.
 * Resolved against the trader's own accounts only: an id that is not theirs reaches nothing.
 * Pure.
 */

import { DIRECTIVE, MANUAL_FAMILIES, RESET_MINUTES, SESSION_LIMITS } from "./directive.ts";
import type { FocusFamily, FocusRule, FocusScope, FocusSource } from "./types.ts";

export interface OwnedAccount {
  id: string;
  status: string;
  createdAt: string;
}

/**
 * Which of the trader's accounts a focus would follow. A trader-wide focus takes their accounts as
 * a whole (active first, then most recently created, at most DIRECTIVE.maxAccounts); named
 * accounts are kept only where they are the trader's own.
 */
export function resolveScope(requested: { kind: FocusScope["kind"]; accountIds?: readonly string[] }, owned: readonly OwnedAccount[]): FocusScope | null {
  if (requested.kind === "trader") {
    const ordered = [...owned]
      .sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active") || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
      .slice(0, DIRECTIVE.maxAccounts);
    if (ordered.length === 0) return null;
    return ordered.length === 1 ? { kind: "account", accountIds: [ordered[0]!.id] } : { kind: "trader", accountIds: ordered.map((a) => a.id) };
  }
  const mine = new Set(owned.map((a) => a.id));
  const ids = [...new Set(requested.accountIds ?? [])].filter((id) => mine.has(id)).slice(0, DIRECTIVE.maxAccounts);
  if (ids.length === 0) return null;
  return ids.length === 1 ? { kind: "account", accountIds: [ids[0]!] } : { kind: "accounts", accountIds: ids };
}


/** A manual focus from the start page's choices, or null when the choices do not name one. */
export function manualInput(family: string, limit: string, account: string, owned: readonly OwnedAccount[], hour = ""): { rule: FocusRule; scope: FocusScope; source: FocusSource } | null {
  if (!(MANUAL_FAMILIES as readonly string[]).includes(family)) return null;
  const n = Number(limit);
  const h = Number(hour);
  const rule: FocusRule | null =
    (family as FocusFamily) === "post-loss-reset"
      ? { family: "post-loss-reset", minutes: RESET_MINUTES }
      : (family as FocusFamily) === "time-window"
        ? /^\d{1,2}$/u.test(hour) && Number.isInteger(h) && h >= 0 && h <= 23
          ? { family: "time-window", hour: h }
          : null
        : (SESSION_LIMITS as readonly number[]).includes(n)
          ? { family: "session-limit", maxTrades: n }
          : null;
  if (!rule) return null;
  const scope = account === "all" ? resolveScope({ kind: "trader" }, owned) : resolveScope({ kind: "account", accountIds: [account] }, owned);
  return scope ? { rule, scope, source: { kind: "manual" } } : null;
}

/**
 * Whether the current focus is already the one an Insight would start. Same Insight key, and the
 * same accounts; a trader-wide focus matches a trader-wide proposal even if the trader has added
 * an account since, because both are "the trader as a whole".
 */
export function sameInsightFocus(current: { source: FocusSource; scope: FocusScope } | null, key: string, scope: FocusScope): boolean {
  if (!current || current.source.kind !== "insight" || current.source.key !== key) return false;
  if (current.scope.kind === "trader" && scope.kind === "trader") return true;
  return [...current.scope.accountIds].sort().join(",") === [...scope.accountIds].sort().join(",");
}

/** Whether the current focus already follows this rule on these accounts: starting it again would only reset its evidence. */
export function sameRuleFocus(current: { rule: FocusRule; scope: FocusScope } | null, rule: FocusRule, scope: FocusScope): boolean {
  if (!current || JSON.stringify(current.rule) !== JSON.stringify(rule)) return false;
  if (current.scope.kind === "trader" && scope.kind === "trader") return true;
  return [...current.scope.accountIds].sort().join(",") === [...scope.accountIds].sort().join(",");
}
