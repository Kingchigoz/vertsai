import { createHash } from "node:crypto";

/*
 * Whose browser a loading screen's presentation hint belongs to. Server code only (it uses
 * node:crypto); no client file may import it.
 *
 * ─── What this is for, and all it is for ───────────────────────────────────────────
 *
 * The presentation hint (lib/presence) and Finance's per-tab skeleton memory say what the
 * trader's own pages last established — whether they have accounts, which kinds, whether an
 * account has records. If a different trader signs in on the same browser, those belong to
 * the previous one. A loading boundary reads no session and no database, so to tell whose
 * they are it compares their tag with a tag of the trader the session cookie names.
 *
 * That comparison only ever decides whether to IGNORE cached presentation state. It grants
 * nothing, authorises nothing, selects nothing: a mismatch, or anything undecodable, draws
 * the neutral frame, and the server — which verifies the session properly, with revocation —
 * decides everything the trader then sees.
 *
 * ─── Reading the session cookie without verifying it ───────────────────────────────
 *
 * A Firebase session cookie is a JWT with the same claims as an ID token, so its `sub` is the
 * uid. It is decoded here WITHOUT verification, which is safe only because of the above: the
 * worst a forged or stale cookie can do is choose which skeleton its own holder sees for one
 * frame. Never use this for identity, access, ownership or anything a person could gain from;
 * that is getSessionUser's job. The uid never leaves this function — only its one-way tag.
 */

const UID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * The one-way tag of a trader: stable, so the same trader always matches, and not the uid
 * itself, so neither the cookie nor the page ever carries it.
 */
export function presenceTag(uid: string): string {
  return createHash("sha256").update(`vertsai-presence:${uid}`).digest("hex").slice(0, 16);
}

/**
 * The tag of the trader a session cookie names, or null for anything that is not a readable
 * JWT with a plausible `sub`. Unverified — see above for why that is enough here, and only here.
 */
export function presenceTagFromSessionCookie(cookie: string | undefined | null): string | null {
  if (typeof cookie !== "string" || cookie.length > 8192) return null;
  const parts = cookie.split(".");
  if (parts.length !== 3) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8"));
    const sub = typeof claims === "object" && claims !== null ? (claims as { sub?: unknown }).sub : undefined;
    return typeof sub === "string" && UID.test(sub) ? presenceTag(sub) : null;
  } catch {
    return null;
  }
}
