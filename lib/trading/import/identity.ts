import { createHash } from "node:crypto";

/** Server-side import identity, kept out of browser-visible manual request helpers.
 * Same account-scoped fill membership in the same order gives the same document ID.
 * Parser/financial schema versions must not affect this hash. Transactional create
 * protects exact retries; differently grouped overlapping imports need conflict checks.
 */
export function tradeIdForImportedTrade(fingerprints: readonly string[], occurrence = 0): string {
  if (fingerprints.length === 0) {
    throw new Error("A reconstructed trade with no fills has no identity.");
  }
  if (!Number.isSafeInteger(occurrence) || occurrence < 0) throw new Error("Invalid trade occurrence.");
  const material = fingerprints.join("\n") + (occurrence ? `\noccurrence-v1:${occurrence}` : "");
  const digest = createHash("sha256").update(material).digest("hex");
  return `import-${digest.slice(0, 40)}`;
}
