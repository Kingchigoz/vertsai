import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";

import { getAdminAuth } from "@/lib/auth/admin";
import {
  MAX_AUTH_AGE_SECONDS,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/auth/constants";
import { decideMint, type SessionFailure } from "@/lib/auth/session-policy";

export type { SessionFailure };

/** What a server component needs to know about the signed-in trader. */
export interface SessionUser {
  uid: string;
  email: string | null;
  name: string | null;
  picture: string | null;
  /** Preserved so verification can be required later without re-architecting. */
  emailVerified: boolean;
}

const isProduction = process.env.NODE_ENV === "production";

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: isProduction,
    // Lax rather than Strict: Strict drops the cookie on the return leg of Google's
    // redirect fallback, which silently signs people out. Lax still withholds it from
    // cross-site POST and DELETE.
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export class SessionError extends Error {
  constructor(readonly reason: SessionFailure) {
    super(reason);
    this.name = "SessionError";
  }
}

/** Outcome of a successful mint, so callers can log which path was taken. */
export type SessionMintKind = "initial" | "renewal";

/** What the session route needs after a successful, already-verified mint. */
export interface SessionMint {
  kind: SessionMintKind;
  uid: string;
}

/**
 * Decide whether this request may skip the sign-in freshness requirement.
 *
 * Renewal qualifies only when the caller already presents a session cookie that passes
 * full server-side verification — including the revocation check — AND that cookie
 * belongs to the same uid as the ID token being offered.
 *
 * Anything else (absent, malformed, expired, revoked, or a different user's cookie)
 * does not qualify, and the caller falls back to the five-minute rule.
 *
 * This concedes nothing: the freshness rule exists so that a leaked ID token alone
 * cannot be traded for a five-day session. Skipping it here requires already holding a
 * valid session cookie for that same user — and whoever holds that already has the
 * session the rule was protecting.
 */
async function verifiedSessionUid(): Promise<string | null> {
  const store = await cookies();
  const existing = store.get(SESSION_COOKIE)?.value;
  if (!existing) return null;

  try {
    // `true` keeps the revocation check on: a revoked cookie must not qualify.
    const claims = await getAdminAuth().verifySessionCookie(existing, true);
    return claims.uid;
  } catch {
    // Absent, malformed, expired and revoked all collapse to "no valid session".
    return null;
  }
}

/**
 * Exchange a Firebase ID token for a session cookie.
 *
 * Initial creation requires a sign-in from the last five minutes. Renewal — a caller
 * already holding a valid session cookie for the same uid — does not, because
 * `auth_time` records the original sign-in and never advances as the ID token
 * refreshes. Requiring freshness on renewal is what made every refresh past the
 * five-minute mark fail, so the session never slid forward.
 *
 * Throws `SessionError` with a reason; the route maps every reason to an opaque 401.
 */
export async function createSession(idToken: string): Promise<SessionMint> {
  const auth = getAdminAuth();

  let decoded;
  try {
    decoded = await auth.verifyIdToken(idToken, true);
  } catch {
    throw new SessionError("invalid-id-token");
  }

  const decision = decideMint({
    tokenUid: decoded.uid,
    authTimeSeconds: decoded.auth_time,
    nowSeconds: Date.now() / 1000,
    existingSessionUid: await verifiedSessionUid(),
    maxAuthAgeSeconds: MAX_AUTH_AGE_SECONDS,
  });

  if (!decision.allow) {
    throw new SessionError(decision.reason);
  }

  let sessionCookie: string;
  try {
    sessionCookie = await auth.createSessionCookie(idToken, {
      expiresIn: SESSION_MAX_AGE_SECONDS * 1000,
    });
  } catch {
    throw new SessionError("session-cookie-mint-failed");
  }

  const store = await cookies();
  store.set(SESSION_COOKIE, sessionCookie, cookieOptions(SESSION_MAX_AGE_SECONDS));

  return { kind: decision.kind, uid: decoded.uid };
}

/**
 * The authoritative check. Expired, malformed, tampered and revoked cookies all throw,
 * and every failure resolves to `null` — failure always lands on "signed out".
 *
 * `true` enables the revocation check, which is what makes a future "sign out all
 * devices" actually take effect.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const cookie = store.get(SESSION_COOKIE)?.value;
  if (!cookie) return null;

  try {
    const claims = await getAdminAuth().verifySessionCookie(cookie, true);
    return {
      uid: claims.uid,
      email: claims.email ?? null,
      name: (claims.name as string | undefined) ?? null,
      picture: (claims.picture as string | undefined) ?? null,
      emailVerified: claims.email_verified === true,
    };
  } catch {
    return null;
  }
}

/**
 * getSessionUser, once per server render.
 *
 * When a Finance layout and its page render in the same request, both need the signed-in
 * user; this makes that one verification instead of two. It changes nothing about what is
 * checked: each request still verifies the cookie with revocation checking, exactly as
 * getSessionUser does. For rendering only; server actions call getSessionUser directly.
 */
export const getRequestSessionUser = cache(getSessionUser);

/** Normal sign-out: drop this device's session and leave other devices alone. */
export async function clearSession(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", cookieOptions(0));
}

/**
 * Invalidate every session for a user, everywhere.
 *
 * Deliberately NOT wired to the sign-out button: logging out of a laptop should not
 * end the session on a phone. Reserved for "sign out all devices", password and
 * security events, and compromise response.
 */
export async function revokeAllSessions(uid: string): Promise<void> {
  await getAdminAuth().revokeRefreshTokens(uid);
}
