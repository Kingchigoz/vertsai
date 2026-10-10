import "server-only";
import { randomUUID } from "node:crypto";
import { FieldPath } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firestore/admin";
import { decodeTradeForImportIndex } from "@/lib/firestore/trades";
import { digest, sourceEventIdentities, type SourceEventIdentity } from "@/lib/trading/import/event-identity";
import { executionIdentityBasis } from "@/lib/trading/executions";
import { IMPORT_BUDGET, ImportSafetyError, validateWork, type ImportItemRecord, type ImportJob } from "@/lib/trading/import/jobs";
import type { Trade } from "@/lib/trading/trades";
import { accountRef, addClaims, assertPath, coverageRef, readClaimDocuments, writeClaims, type Coverage } from "./execution-claims";

function legacyIdentities(trade: Trade): SourceEventIdentity[] {
  if(trade.financial)throw new ImportSafetyError("legacy-review-required","Versioned financial records require their immutable source identities.");
  return [...sourceEventIdentities(trade.executions.map((e, i) => ({
    ...e,
    symbol: trade.symbol,
    orderId: null,
    sourceAccountRef: null,
    reportedPnlMinor: null,
    line: i + 1,
    raw: {},
  })), trade.market).values()].map((identity) => ({
    ...identity,
    stream: digest(["legacy", trade.id]),
    allocationIds: [trade.id],
  }));
}

/** Prefer the immutable source evidence that created a modern imported Trade. Old
 * imports predate durable manifests and retain the conservative legacy fallback. */
async function identitiesForTrade(
  tx: FirebaseFirestore.Transaction,
  uid: string,
  accountId: string,
  trade: Trade,
): Promise<{ identities: SourceEventIdentity[]; legacy: boolean }> {
  if (!trade.importId) return { identities: legacyIdentities(trade), legacy: true };
  const importRef = getAdminDb().collection("users").doc(uid).collection("imports").doc(trade.importId);
  const jobDoc = await tx.get(importRef);
  const job = jobDoc.data() as ImportJob | undefined;
  // Pre-Phase-1 import records have no durable job contract.
  if (!jobDoc.exists || job?.version !== 1 || typeof job.planDigest !== "string") {
    return { identities: legacyIdentities(trade), legacy: true };
  }
  if (job.accountId !== accountId) throw new ImportSafetyError("legacy-review-required", "A historical import has inconsistent account identity evidence.");
  const matches = await tx.get(importRef.collection("items").where("resolvedTradeId", "==", trade.id).limit(2));
  if (matches.size !== 1) throw new ImportSafetyError("legacy-review-required", "A modern imported trade has incomplete source identity evidence.");
  const item = matches.docs[0]!.data() as ImportItemRecord;
  if (item.state !== "committed" || item.resolvedTradeId !== trade.id || item.digest !== digest(item.work)) {
    throw new ImportSafetyError("legacy-review-required", "A modern imported trade has inconsistent source identity evidence.");
  }
  if(trade.financial){const {readHandoffJobPlan}=await import("./import-job-handoff");const full=await readHandoffJobPlan(tx,uid,accountId,trade.importId);if(full.work.filter(work=>work.tradeId===item.work.tradeId&&digest(work)===item.digest).length!==1)throw new ImportSafetyError("legacy-review-required","Source item does not match its verified full plan.");}else validateWork([item.work], accountId);
  if (item.work.tradeId !== trade.id || executionIdentityBasis(item.work.input) !== executionIdentityBasis(trade)) {
    // The original evidence remains durable, but it no longer describes this edited
    // execution. Publishing guessed replacement claims would make coverage falsely valid.
    throw new ImportSafetyError("legacy-review-required", "An imported trade's execution identity changed and requires claim review.");
  }
  return { identities: item.work.identities, legacy: false };
}

/** Explicit server maintenance operation. Never called by preview or commit.
 * One invocation processes one trade (query limit 2), bounding transaction work by
 * claimsPerItem. Existing trade documents and monetary values are never rewritten.
 * A changing account token invalidates the generation; restart explicitly.
 */
export async function backfillImportCoveragePage(uid: string, accountId: string, restart = false): Promise<Coverage> {
  assertPath(uid); assertPath(accountId);
  return getAdminDb().runTransaction(async (tx) => {
    const account = await tx.get(accountRef(uid, accountId));
    if (!account.exists) throw new ImportSafetyError("account-unavailable", "The destination account is unavailable.");
    const token = account.data()?.tradeMutationToken ?? null;
    const saved = (await tx.get(coverageRef(uid, accountId))).data() as Coverage | undefined;
    let coverage: Coverage = saved ?? { version: 1, generation: randomUUID(), token, state: "building", cursor: null, scanned: 0 };
    if (restart) coverage = { version: 1, generation: randomUUID(), token, state: "building", cursor: null, scanned: 0 };
    if (coverage.token !== token) throw new ImportSafetyError("coverage-changed", "Account history changed during index preparation. Restart preparation.");
    if (coverage.state === "complete") return coverage;
    let query = getAdminDb().collection("users").doc(uid).collection("trades").where("accountId", "==", accountId).orderBy(FieldPath.documentId());
    if (coverage.cursor) query = query.startAfter(coverage.cursor);
    const page = await tx.get(query.limit(2));
    const doc = page.docs[0];
    if (doc) {
      const trade = await decodeTradeForImportIndex(doc.id,doc.data(),{uid,transaction:tx});
      if (trade.accountId !== accountId || trade.executions.length > IMPORT_BUDGET.claimsPerItem) throw new ImportSafetyError("legacy-review-required", "A historical trade requires bounded manual index review.");
      const evidence = await identitiesForTrade(tx, uid, accountId, trade);
      const identities = evidence.identities;
      const documents = await readClaimDocuments(tx, uid, accountId, coverage, identities);
      addClaims(documents, identities, trade.id, evidence.legacy);
      writeClaims(tx, uid, accountId, coverage, documents);
      coverage = { ...coverage, cursor: doc.id, scanned: coverage.scanned + 1 };
    }
    coverage = { ...coverage, state: page.docs.length <= 1 ? "complete" : "building" };
    tx.set(coverageRef(uid, accountId), coverage);
    return coverage;
  });
}
