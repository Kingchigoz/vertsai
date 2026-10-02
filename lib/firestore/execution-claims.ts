import "server-only";
import { randomUUID } from "node:crypto";
import { getAdminDb } from "@/lib/firestore/admin";
import { digest, sameObservation, type SourceEventIdentity } from "@/lib/trading/import/event-identity";
import { IMPORT_BUDGET, ImportSafetyError } from "@/lib/trading/import/jobs";

type Tx = FirebaseFirestore.Transaction;
export interface ClaimBinding { identity: SourceEventIdentity; tradeIds: string[]; legacy: boolean }
export interface ClaimDocument { version: 1; bindings: ClaimBinding[] }
export interface Coverage { version: 1; generation: string; token: string | null; state: "building" | "complete"; cursor: string | null; scanned: number }
export const accountRef = (uid: string, accountId: string) => getAdminDb().collection("users").doc(uid).collection("accounts").doc(accountId);
export const coverageRef = (uid: string, accountId: string) => accountRef(uid, accountId).collection("importIdentity").doc("coverage");
export const claimRef = (uid: string, accountId: string, generation: string, family: string) => accountRef(uid, accountId).collection("executionClaims").doc(digest([generation, family]));
export function assertPath(value: string): void {
  if (typeof value !== "string" || !value || value.includes("/") || value === "." || value === ".." || value.length > 256) throw new ImportSafetyError("invalid-path", "Invalid import owner or account.");
}
/** No history scan: an unindexed empty account is established with one bounded query.
 * Non-import trade mutations change the account token, making old coverage unusable.
 */
export async function readCoverage(tx: Tx, uid: string, accountId: string): Promise<Coverage> {
  assertPath(uid); assertPath(accountId);
  const account = await tx.get(accountRef(uid, accountId));
  if (!account.exists) throw new ImportSafetyError("account-unavailable", "The destination account is unavailable.");
  const token = account.data()?.tradeMutationToken ?? null;
  const held = (await tx.get(coverageRef(uid, accountId))).data() as Coverage | undefined;
  if (held?.version === 1 && held.state === "complete" && held.token === token) return held;
  const existing = await tx.get(getAdminDb().collection("users").doc(uid).collection("trades").where("accountId", "==", accountId).limit(1));
  if (!existing.empty) throw new ImportSafetyError("identity-coverage-required", "This account needs its execution index prepared before importing. No history is guessed or skipped.");
  return { version: 1, generation: randomUUID(), token, state: "complete", cursor: null, scanned: 0 };
}
export async function readClaimDocuments(tx: Tx, uid: string, accountId: string, coverage: Coverage, identities: readonly SourceEventIdentity[]): Promise<Map<string, ClaimDocument>> {
  const families = [...new Set(identities.map((id) => id.family))];
  if (identities.length > IMPORT_BUDGET.claimsPerItem || families.length > IMPORT_BUDGET.claimsPerItem) throw new ImportSafetyError("resource-limit", "A position exceeds the identity lookup budget.");
  const docs = await Promise.all(families.map((family) => tx.get(claimRef(uid, accountId, coverage.generation, family))));
  return new Map(families.map((family, i) => {
    const value = docs[i]!.data() as ClaimDocument | undefined;
    if (value && (value.version !== 1 || !Array.isArray(value.bindings) || value.bindings.length > IMPORT_BUDGET.membersPerClaim)) throw new ImportSafetyError("invalid-index", "The execution index needs repair.");
    return [family, value ?? { version: 1, bindings: [] }];
  }));
}
const conflict = () => new ImportSafetyError("identity-ambiguous", "This file overlaps existing executions, but their identity or allocation cannot be established safely. Review the overlap before importing.");
const sameOwners = (bindings: readonly ClaimBinding[]): boolean => {
  if (bindings.length < 2 || bindings.some((binding) => binding.legacy)) return false;
  const first = JSON.stringify([...bindings[0]!.tradeIds].sort());
  return bindings.every((binding) => JSON.stringify([...binding.tradeIds].sort()) === first);
};

/** Returns an existing owner only when all evidence agrees; partial overlap is blocked. */
export function resolveClaimOwner(documents: Map<string, ClaimDocument>, identities: readonly SourceEventIdentity[], tradeId: string): string | null {
  let owner: string | null = null, missing = false;
  for (const identity of identities) {
    const bindings = documents.get(identity.family)?.bindings ?? [];
    if (!bindings.length) { missing = true; continue; }
    let matches = bindings.filter((b) => sameObservation(b.identity, identity));
    // Older Phase-1 code could append the same singleton observation once per source
    // stream. It is safe to treat those aliases as one only when their durable owners
    // are identical; differing owners remain genuinely ambiguous.
    if (matches.length > 1 && sameOwners(matches)) matches = [matches[0]!];
    if (matches.length !== 1) {
      // Different observed occurrences within this very same source stream are valid.
      if (!matches.length && bindings.every((b) => !b.legacy && b.identity.stream === identity.stream && b.identity.multiplicity === identity.multiplicity)) { missing = true; continue; }
      throw conflict();
    }
    const match = matches[0]!;
    if (match.legacy && (bindings.length > 1 || identity.multiplicity > 1)) throw conflict();
    if (match.tradeIds.includes(tradeId)) {
      if (owner && owner !== tradeId) throw conflict();
      owner = tradeId;
    } else if (!match.legacy && match.identity.stream === identity.stream && match.identity.allocationIds?.includes(tradeId)) {
      missing = true; // Second, explicitly reconstructed piece of a crossing execution.
    } else {
      if (match.tradeIds.length !== 1) throw conflict();
      const found = match.tradeIds[0]!;
      if (owner && owner !== found) throw conflict();
      owner = found;
    }
  }
  if (owner && missing) throw conflict();
  return owner;
}
export function addClaims(documents: Map<string, ClaimDocument>, identities: readonly SourceEventIdentity[], tradeId: string, legacy = false): void {
  for (const identity of identities) {
    const document = documents.get(identity.family) ?? { version: 1 as const, bindings: [] };
    let binding = document.bindings.find((b) => b.identity.stream === identity.stream && b.identity.event === identity.event && b.identity.occurrence === identity.occurrence);
    if (!binding && !legacy) {
      const aliases = document.bindings.filter((candidate) => sameObservation(candidate.identity, identity));
      if (aliases.length > 1 && (!sameOwners(aliases) || !aliases.every((alias) => alias.tradeIds.includes(tradeId)))) throw conflict();
      if (aliases.length >= 1) {
        binding = aliases[0]!;
        if (aliases.length > 1) document.bindings = document.bindings.filter((candidate) => !aliases.includes(candidate) || candidate === binding);
        /* A singleton legacy observation becomes stronger modern evidence once the
         * matching durable source observation arrives. Repeated legacy evidence is
         * rejected by resolveClaimOwner before this point. */
        if (binding.legacy && binding.tradeIds.includes(tradeId)) {
          binding.identity = identity;
          binding.legacy = false;
        }
      }
    }
    if (!binding) { binding = { identity, tradeIds: [], legacy }; document.bindings.push(binding); }
    if (!binding.tradeIds.includes(tradeId)) binding.tradeIds.push(tradeId);
    if (document.bindings.length > IMPORT_BUDGET.membersPerClaim || binding.tradeIds.length > IMPORT_BUDGET.membersPerClaim) throw new ImportSafetyError("resource-limit", "An execution identity exceeds the safe claim budget.");
    documents.set(identity.family, document);
  }
}
export function writeClaims(tx: Tx, uid: string, accountId: string, coverage: Coverage, documents: Map<string, ClaimDocument>): void {
  if (new TextEncoder().encode(JSON.stringify([...documents.values()])).length > IMPORT_BUDGET.claimBytes) throw new ImportSafetyError("resource-limit", "The claim transaction exceeds its byte budget.");
  for (const [family, document] of documents) tx.set(claimRef(uid, accountId, coverage.generation, family), document);
}
