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
