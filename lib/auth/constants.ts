/**
 * Shared between the proxy and the server session helpers.
 *
 * Deliberately free of imports: `proxy.ts` reads the cookie name, and pulling in
 * anything from `lib/auth/session.ts` would drag firebase-admin into the proxy
 * bundle, which the Next docs warn against and which we do not need there.
 */
export const SESSION_COOKIE = "vertsai_session";

/** Five days. Firebase allows 5 minutes to 14 days for a session cookie. */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 5;

/**
 * A session may only be minted from a sign-in that happened within this window, so a
 * stolen long-lived ID token cannot be exchanged for a fresh cookie.
 */
export const MAX_AUTH_AGE_SECONDS = 5 * 60;
