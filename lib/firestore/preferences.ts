import "server-only";

import { getAdminDb } from "@/lib/firestore/admin";
import { readDisplayName } from "@/lib/display-name";
import { readTheme, type Theme } from "@/lib/theme";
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
 * Which of the two visual systems this trader has chosen.
 *
 * ─── Why it is on the account and not only in a cookie ─────────────────────────────
 *
 * A cookie is a fact about a browser; this is a fact about a person. Someone who has told
 * Vertsai they read it in dark has said something that should still be true on their laptop
 * tomorrow, so the cookie renders the page and this remembers the decision.
 *
 * Read through the same parser the rest of the product uses, so a value written by a future
 * version — or by nothing at all — resolves to "no opinion" rather than to a theme nobody
 * picked. Absence is the answer for a trader who has never chosen, and it is deliberately
 * distinguishable from having chosen light.
 */
export async function getThemePreference(uid: string): Promise<Theme | null> {
  const doc = await preferencesDoc(uid).get();
  return readTheme(doc.exists ? doc.data()?.theme : undefined);
}

export async function setThemePreference(uid: string, theme: Theme): Promise<void> {
  await preferencesDoc(uid).set(
    { theme, updatedAt: new Date().toISOString() },
    { merge: true },
  );
}

/**
 * The name Vertsai shows this trader by, when they have set one in Settings. Null means
 * they never have, and the name from how they signed in is used. Coach keeps its own
 * "what should I call you" answer and does not read this.
 */
export async function getDisplayNamePreference(uid: string): Promise<string | null> {
  const doc = await preferencesDoc(uid).get();
  return readDisplayName(doc.exists ? doc.data()?.displayName : undefined);
}

export async function setDisplayNamePreference(uid: string, name: string): Promise<void> {
  await preferencesDoc(uid).set(
    { displayName: name, updatedAt: new Date().toISOString() },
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
