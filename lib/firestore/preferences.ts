import "server-only";

import { getAdminDb } from "@/lib/firestore/admin";
import { parseScope, serialiseScope, type AccountScope } from "@/lib/trading/scope";

/**
 * Per-trader preferences, stored under the owner's own uid like everything else.
 *
 * Phase 1 needs one field: which accounts the trader is currently looking at. It is
 * stored rather than kept in a cookie so the choice follows them between devices, and
 * it is parsed on the way out — a stored scope naming an account that has since been
 * deleted, or one that was never theirs, resolves to nothing rather than to everything.
 */
function preferencesDoc(uid: string) {
  return getAdminDb().collection("users").doc(uid).collection("preferences").doc("current");
}

export async function getScopePreference(uid: string): Promise<AccountScope> {
  const doc = await preferencesDoc(uid).get();
  return parseScope(doc.exists ? doc.data()?.scope : undefined);
}

export async function setScopePreference(
  uid: string,
  scope: AccountScope,
): Promise<void> {
  await preferencesDoc(uid).set(
    { scope: serialiseScope(scope), updatedAt: new Date().toISOString() },
    { merge: true },
  );
}

/**
 * Which clock a source's timestamps are written in.
 *
 * ─── Why this is stored per source and not per account ─────────────────────────────
 *
 * It is a fact about how a broker writes its exports, not about where a trader keeps
 * their money. The same firm exporting for two accounts writes both in the same clock,
 * and an account already carries a timezone meaning something different — the boundary
 * its trading days are cut on, which may well be the exchange's rather than the
 * trader's.
 *
 * Confirmed once, reused afterwards, and always shown in the preview so a wrong answer
 * is visible rather than permanent. Never guessed: a file with no zone in it and no
 * stored answer stops and asks, because the cost of guessing is every trade landing on
 * the wrong day with nothing on screen looking wrong.
 */
export async function getImportTimezone(uid: string, provider: string): Promise<string | null> {
  const doc = await preferencesDoc(uid).get();
  const held = doc.exists ? doc.data()?.importTimezones : undefined;
  if (typeof held !== "object" || held === null) return null;
  const value = (held as Record<string, unknown>)[provider];
  return typeof value === "string" && value !== "" ? value : null;
}

export async function setImportTimezone(
  uid: string,
  provider: string,
  timezone: string,
): Promise<void> {
  await preferencesDoc(uid).set(
    { importTimezones: { [provider]: timezone }, updatedAt: new Date().toISOString() },
    { merge: true },
  );
}
