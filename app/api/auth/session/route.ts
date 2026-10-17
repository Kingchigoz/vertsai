import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";

import { SessionError, clearSession, createSession } from "@/lib/auth/session";
import { getThemePreference } from "@/lib/firestore/preferences";
import { FIRST_RUN_COOKIE } from "@/lib/first-run";
import { DEFAULT_THEME, themeAfterSessionSync, type Theme } from "@/lib/theme";
import { clearThemeCookie, setThemeCookie } from "@/lib/theme-cookie";

/**
 * Session lifecycle.
 *
 * POST   mint a session cookie from a freshly verified Firebase ID token
 * DELETE drop this device's session
 *
 * Neither handler ever returns token material.
 */

/**
 * CSRF defence.
 *
 * Minting already requires a valid Firebase ID token in the body, which a hostile
 * origin cannot obtain for someone else. The realistic attack is a forged *logout* —
 * a nuisance rather than a takeover. SameSite=Lax already withholds the cookie from
 * cross-site POST and DELETE; this is the second lock.
 */
function isSameOrigin(request: NextRequest): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";

  // Older clients that do not send Sec-Fetch-Site: compare Origin to Host.
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  let idToken: unknown;
  try {
    ({ idToken } = await request.json());
  } catch {
    return NextResponse.json({ error: "Malformed request." }, { status: 400 });
  }

  if (typeof idToken !== "string" || idToken.length === 0) {
    return NextResponse.json({ error: "Missing credentials." }, { status: 400 });
  }

  let uid: string;
  try {
    ({ uid } = await createSession(idToken));
  } catch (error) {
    /*
     * Server-side diagnostics only. The reason is a fixed enum — never a token, a
     * cookie, a uid, an email or any part of a credential — so a refusal can be told
     * apart in logs without anything sensitive being written down.
     *
     * "stale-sign-in" here means an initial mint was attempted from an old sign-in.
     * Renewals no longer reach it.
     */
    const reason =
      error instanceof SessionError ? error.reason : "unexpected-error";
    console.warn(`[auth] session mint refused: ${reason}`);

    // The response stays opaque: the caller learns it was refused, nothing more.
    return NextResponse.json({ error: "Could not start a session." }, { status: 401 });
  }

  /*
   * A theme cookie is a rendering hint for one authenticated user, not a browser-wide
   * identity. Refresh it from the account whenever the session is established or renewed:
   * this prevents a previous user's cookie from winning, and lets a choice made on another
   * device take effect on the next normal session sync rather than a year later.
   *
   * Theme persistence must never decide whether authentication succeeds. A failed
   * preference read is not "no preference": the cookie write is skipped and the browser keeps
   * the theme it already has (MOBILE-GLITCH-001). Otherwise a transient Firestore error at a
   * renewal repainted a light user dark. A successful read always rewrites the cookie, so on a
   * shared phone one account's choice does not carry over to the next.
   */
  let preference: Theme | null | undefined;
  try {
    preference = await getThemePreference(uid);
  } catch {
    // Read failed: skip the write below, so this browser keeps the theme it has.
    preference = undefined;
  }
  const next = themeAfterSessionSync(preference);
  if (next) {
    try {
      await setThemeCookie(next);
    } catch {
      /* A response-cookie failure is no reason to turn a valid login into a half-login. */
      try {
        await setThemeCookie(DEFAULT_THEME);
      } catch {
        // The signed-in shell can still resolve the account preference directly.
      }
    }
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  // Normal sign-out clears this device only. Refresh tokens are left intact so other
  // devices stay signed in; revoking everywhere is a separate, deliberate action.
  await clearSession();
  await clearThemeCookie();
  // The next sign-in is a new visit: empty-screen examples play again (lib/first-run.ts).
  (await cookies()).delete(FIRST_RUN_COOKIE);

  return NextResponse.json({ ok: true });
}
