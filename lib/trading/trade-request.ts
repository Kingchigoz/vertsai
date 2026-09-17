import { createHash } from "node:crypto";

/** One browser-visible Add Trade attempt. UUID v4 is generated on the server. */
const TRADE_CREATE_REQUEST_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isTradeCreateRequestId(value: unknown): value is string {
  return typeof value === "string" && TRADE_CREATE_REQUEST_ID.test(value);
}

/** The one Firestore document a manual create request is allowed to produce. */
export function tradeIdForCreateRequest(requestId: string): string {
  if (!isTradeCreateRequestId(requestId)) {
    throw new Error("The trade save request is invalid; nothing was saved.");
  }
  return `manual-${requestId}`;
}

/**
 * The one Firestore document a reconstructed trade is allowed to produce.
 *
 * ─── Why the id is derived from the fills ──────────────────────────────────────────
 *
 * A manual save is one deliberate act, so its id comes from the request that made it.
 * An imported trade is not an act at all — it is a reading of a file, and the same file
 * read twice must produce the same trade rather than a second copy of it. So the id is a
 * hash of exactly what the trade is made of: its fills, in order, already fingerprinted
 * against the account they belong to.
 *
 * The preview's duplicate check is what a trader sees. This is what makes it true. Even
 * if the check were skipped, raced or retried, `transaction.create` cannot write a
 * second document at an id that already exists — so a duplicate is not something the
 * database will hold, rather than something the code tries not to send it.
 */
export function tradeIdForImportedTrade(fingerprints: readonly string[]): string {
  if (fingerprints.length === 0) {
    throw new Error("A reconstructed trade with no fills has no identity.");
  }
  const digest = createHash("sha256").update(fingerprints.join("\n")).digest("hex");
  return `import-${digest.slice(0, 40)}`;
}
