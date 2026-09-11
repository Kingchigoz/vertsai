/**
 * The rule that decides whether an ID token may be exchanged for a session cookie.
 *
 * Kept pure and free of `server-only`, firebase-admin and `next/headers` so the
 * security-critical decision can be tested directly, without live credentials or a
 * network. `lib/auth/session.ts` does the I/O — verifying the token and the existing
 * cookie — and hands the results here.
 */

export type SessionFailure =
  | "invalid-id-token"
  | "stale-sign-in"
  | "session-cookie-mint-failed";

export type MintDecision =
  | { allow: true; kind: "initial" | "renewal" }
  | { allow: false; reason: SessionFailure };

export interface MintInput {
  /** uid from the freshly verified ID token. */
  tokenUid: string;
  /** `auth_time` claim: when the user actually signed in. Does not advance on refresh. */
  authTimeSeconds: number;
  nowSeconds: number;
  /**
   * uid from the caller's existing session cookie, but ONLY if that cookie passed full
   * verification including the revocation check. Absent, malformed, expired and revoked
   * cookies must all arrive here as `null`.
   */
  existingSessionUid: string | null;
  maxAuthAgeSeconds: number;
}

export function decideMint(input: MintInput): MintDecision {
  const {
    tokenUid,
    authTimeSeconds,
    nowSeconds,
    existingSessionUid,
    maxAuthAgeSeconds,
  } = input;

  // Renewal: the caller already holds a verified session cookie for this same user.
  //
  // Skipping the freshness rule here concedes nothing. That rule exists so a leaked ID
  // token *on its own* cannot be traded for a five-day session; qualifying for renewal
  // requires already presenting a valid session cookie for the same uid, and whoever
  // holds that already has the session the rule protects.
  // Both uids must be non-empty: two empty strings are equal, and an absent identity
  // must never satisfy an identity check. Firebase never issues an empty uid, so this
  // guards against a malformed claim rather than a realistic token.
  if (existingSessionUid && tokenUid && existingSessionUid === tokenUid) {
    return { allow: true, kind: "renewal" };
  }

  // Everything else is an initial mint and must come from a recent sign-in. That
  // includes a cookie belonging to a different user: one person's session must never
  // extend another's.
  const authAge = nowSeconds - authTimeSeconds;
  if (authAge > maxAuthAgeSeconds) {
    return { allow: false, reason: "stale-sign-in" };
  }

  return { allow: true, kind: "initial" };
}
