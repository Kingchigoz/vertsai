import "server-only";

import { getAdminDb } from "@/lib/firestore/admin";
import { getTrade, verifyTradeParentInTransaction } from "@/lib/firestore/trades";
import { isExactInstant } from "@/lib/trading/executions";
import type { Trade } from "@/lib/trading/trades";
import {
  JOURNAL_FIELDS, MAX_JOURNAL_TEXT, emptyTradeJournal, validateJournalSaveInput,
  type TradeJournalView,
} from "@/lib/trading/trade-journal";

export class MalformedTradeJournalError extends Error {}
export class JournalParentMissingError extends Error {}
export class JournalConflictError extends Error {
  constructor(readonly current: TradeJournalView) {
    super("This journal changed since it was read. Review the latest saved version before retrying.");
  }
}

function isSafeId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

function journalRef(uid: string, tradeId: string) {
  if (typeof uid !== "string" || !uid.length || uid.length > 128 || uid.includes("/") || uid === "." || uid === ".." || !isSafeId(tradeId)) {
    throw new JournalParentMissingError("That trade is unavailable.");
  }
  return getAdminDb().collection("users").doc(uid).collection("trades").doc(tradeId)
    .collection("journal").doc("content");
}

function decodeJournal(data: FirebaseFirestore.DocumentData): TradeJournalView {
  const allowed = [...JOURNAL_FIELDS, "schemaVersion", "revision", "createdAt", "updatedAt"];
  if (Object.keys(data).length !== allowed.length || Object.keys(data).some((key) => !allowed.includes(key)) ||
    data.schemaVersion !== 1 || !Number.isSafeInteger(data.revision) || data.revision < 1 ||
    !isExactInstant(data.createdAt) || !isExactInstant(data.updatedAt) ||
    Date.parse(data.updatedAt) < Date.parse(data.createdAt)) {
    throw new MalformedTradeJournalError("Stored journal metadata is invalid.");
  }
  for (const field of JOURNAL_FIELDS) {
    const raw = data[field];
    if (raw !== null && (typeof raw !== "string" || raw.length > MAX_JOURNAL_TEXT || !raw.trim() || raw !== raw.trim())) {
      throw new MalformedTradeJournalError(`Stored journal field is invalid: ${field}`);
    }
  }
  return { schemaVersion: 1, preTrade: data.preTrade, duringTrade: data.duringTrade,
    postTrade: data.postTrade, keyTakeaway: data.keyTakeaway, revision: data.revision,
    createdAt: data.createdAt, updatedAt: data.updatedAt };
}

/** Used only for the selected Journal tab. Every read verifies its owned parent. */
export async function getTradeJournal(uid: string, tradeId: string, alreadyVerifiedParent?: Trade): Promise<TradeJournalView> {
  const ref = journalRef(uid, tradeId);
  // Only a trusted server render may pass its same-request verified base record.
  // Client actions always omit it and perform the fresh verified owned-parent read.
  const parent = alreadyVerifiedParent ?? await getTrade(uid, tradeId);
  if (!parent || (alreadyVerifiedParent && alreadyVerifiedParent.id !== tradeId)) {
    throw new JournalParentMissingError("That trade is unavailable.");
  }
  const doc = await ref.get();
  return doc.exists ? decodeJournal(doc.data() ?? {}) : emptyTradeJournal();
}

export async function saveTradeJournal(uid: string, tradeId: string, source: unknown): Promise<TradeJournalView> {
  const ref = journalRef(uid, tradeId);
  const checked = validateJournalSaveInput(source);
  if (!checked.ok) throw new MalformedTradeJournalError("Journal input is invalid.");
  const { expectedRevision, ...content } = checked.input;
  return getAdminDb().runTransaction(async (transaction) => {
    // Verification includes owned account integrity and enriched financial proofs.
    // Reading the parent in this transaction prevents a deleted parent being recreated.
    const parent = await verifyTradeParentInTransaction(uid, tradeId, transaction);
    if (!parent) throw new JournalParentMissingError("That trade is unavailable.");
    const existing = await transaction.get(ref);
    const current = existing.exists ? decodeJournal(existing.data() ?? {}) : emptyTradeJournal();
    if (current.revision !== expectedRevision || current.revision === Number.MAX_SAFE_INTEGER) {
      throw new JournalConflictError(current);
    }
    const now = new Date().toISOString();
    const journal: TradeJournalView = { schemaVersion: 1, ...content,
      revision: current.revision === null ? 1 : current.revision + 1,
      createdAt: current.createdAt ?? now, updatedAt: now };
    if (existing.exists) transaction.set(ref, journal);
    else transaction.create(ref, journal);
    // This is the sole write: no trade rebuild/revision/account mutation generation.
    return journal;
  });
}

export function deleteTradeJournalInTransaction(transaction: FirebaseFirestore.Transaction, uid: string, tradeId: string): void {
  transaction.delete(journalRef(uid, tradeId));
}
