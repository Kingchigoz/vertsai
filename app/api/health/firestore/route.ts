import { NextResponse } from "next/server";

import { getSessionUser } from "@/lib/auth/session";
import { getAdminDb } from "@/lib/firestore/admin";

/**
 * TEMPORARY — Phase 0 only. Delete this route in Phase 1.
 *
 * It exists to answer one question that cannot be answered locally: does
 * `firebase-admin/firestore` load and work inside the Vercel runtime, without
 * reintroducing the ERR_REQUIRE_ESM failure that once took production auth down?
 *
 * The 401 path is the important one. ERR_REQUIRE_ESM is a *module-load* failure — it
 * fires when this module is evaluated, before any handler body runs. So an
 * unauthenticated request returning a clean 401 already proves the import graph loaded
 * in production. A regression would surface as a 500 instead. The authenticated path
 * then proves credentials, connectivity, and round-trip write/read/delete on top.
 *
 * ─── Ownership ──────────────────────────────────────────────────────────────────────
 *
 * GET takes no parameter — not a request object, not a body, not a query string, not a
 * header. There is no syntactic way for a browser to supply a uid to this handler. The
 * only uid in scope comes from getSessionUser(), which reads the HTTP-only session
 * cookie and verifies it against Firebase with revocation checking.
 *
 * The document is written beneath that uid and deleted in the same request. Nothing is
 * left behind, and nothing outside the caller's own subtree is ever addressed.
 */
export const dynamic = "force-dynamic";

/** The only path this route may ever touch, derived solely from the verified session. */
function healthDocRef(uid: string) {
  return getAdminDb()
    .collection("users")
    .doc(uid)
    .collection("_health")
    .doc("ping");
}

export async function GET() {
  const user = await getSessionUser();

  if (!user) {
    // Reaching this line at all is the ESM proof: the module above it loaded.
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const startedAt = Date.now();

  try {
    const ref = healthDocRef(user.uid);

    await ref.set({ checkedAt: new Date().toISOString() });
    const snapshot = await ref.get();
    await ref.delete();

    return NextResponse.json({
      ok: true,
      wrote: true,
      read: snapshot.exists,
      deleted: true,
      roundTripMs: Date.now() - startedAt,
    });
  } catch (error) {
    /*
     * Diagnostics without disclosure: the message names the failure class so a log can
     * tell a missing database apart from a credential problem, and the response says
     * nothing beyond "it failed". No uid, no credential, no path.
     */
    const detail = error instanceof Error ? error.message : "unknown";
    console.error(`[health] firestore round trip failed: ${detail}`);

    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
