import "server-only";

import { getAdminDb } from "@/lib/firestore/admin";
import {
  MAX_REVIEW_TEXT,
  NO_FACTORS,
  isAdherence,
  isExecutionQuality,
  isReviewFactor,
  orderFactors,
  validateReviewInput,
  type ReviewDraft,
  type ReviewFactor,
  type TradeReview,
} from "@/lib/trading/review";
import { isExactInstant } from "@/lib/trading/executions";

/**
 * Review storage.
 *
 * users/{uid}/reviews/{tradeId} — beneath the owner, exactly as trades and setups are,
 * and keyed by the trade it is about.
 *
 * ─── Why the id is the trade's ─────────────────────────────────────────────────────
 *
 * One review per trade, enforced by the shape rather than by a check somebody has to
 * remember. There is no id to allocate, no query to find "the current one", and no way
 * for a double-clicked Save to leave two — the second write lands on the same document
 * the first one did.
 *
 * ─── Why it is not a field on the trade ────────────────────────────────────────────
 *
 * updateTrade rebuilds the whole trade document from a TradeInput and replaces it. A
 * review living there would have to be carried through every one of those paths, and
 * forgetting it in one of them would silently erase a trader's reflection — which is
 * exactly the bug that carrying `setup` through the note action was fixing in 3B.
 *
 * Kept apart, a review save cannot touch fills, P&L, screenshots or the playbook link,
 * because it does not write the document those live in. That is a stronger guarantee
 * than any amount of care in the action layer.
 *
 * It also gives the review a revision of its own. Sharing the trade's would mean saving
 * a review invalidated an open Edit Trade form, and editing a trade invalidated an open
 * review — two unrelated edits fighting over one token.
 *
 * The cost is that deletion is explicit rather than automatic, so it is done inside
 * deleteTrade's own transaction: the trade and its review go, or neither does.
 *
 * ─── What a later phase will want ──────────────────────────────────────────────────
 *
 * "How often does hesitation appear?" is a query over users/{uid}/reviews, which is one
 * collection under one owner with automatic single-field indexes on `factors`,
 * `adherence` and `execution`. Nothing here is aggregated yet; the point is only that
 * doing so later needs no migration.
 *
 * The setup is deliberately not copied here. The trade already names it, and a second
 * copy would go stale the moment a trader refiled the trade — a join across two
 * collections under one uid is the cheaper kind of wrong to be.
 */
export class MalformedReviewError extends Error {}
export class ReviewConflictError extends Error {}
export class ReviewTradeMissingError extends Error {}

function reviewsCollection(uid: string) {
  if (!isSafeId(uid)) throw new MalformedReviewError("Unsafe identifier.");
  return getAdminDb().collection("users").doc(uid).collection("reviews");
}

function tradesCollection(uid: string) {
  if (!isSafeId(uid)) throw new MalformedReviewError("Unsafe identifier.");
  return getAdminDb().collection("users").doc(uid).collection("trades");
}

export function isSafeId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

function bad(field: string): never {
  throw new MalformedReviewError(`invalid or missing field: ${field}`);
}

function toReview(tradeId: string, data: FirebaseFirestore.DocumentData): TradeReview {
  if (!isAdherence(data.adherence)) bad("adherence");
  if (!isExecutionQuality(data.execution)) bad("execution");
  if (typeof data.revision !== "number" || !Number.isSafeInteger(data.revision) || data.revision < 1) {
    bad("revision");
  }
  if (!isExactInstant(data.createdAt)) bad("createdAt");
  if (!isExactInstant(data.updatedAt)) bad("updatedAt");

  /*
   * Factor ids are historical evidence. Retiring one from the picker must leave its id
   * in the domain vocabulary; silently dropping an unknown persisted id would rewrite
   * what the trader said and make future aggregation disagree with storage.
   */
  if (!Array.isArray(data.factors) || !data.factors.every(isReviewFactor)) bad("factors");
  const stored = data.factors as ReviewFactor[];
  if (new Set(stored).size !== stored.length) bad("factors");
  if (stored.includes(NO_FACTORS) && stored.length !== 1) bad("factors");
  const factors = orderFactors(stored);
  if (factors.some((factor, index) => factor !== stored[index])) bad("factors");

  const text = (value: unknown, field: string): string | null => {
    if (value === null) return null;
    if (
      typeof value !== "string" ||
      value === "" ||
      value !== value.trim() ||
      value.length > MAX_REVIEW_TEXT
    ) {
      bad(field);
    }
    return value;
  };

  return {
    tradeId,
    revision: data.revision,
    adherence: data.adherence,
    execution: data.execution,
    factors,
    wentWell: text(data.wentWell, "wentWell"),
    differently: text(data.differently, "differently"),
    mindset: text(data.mindset, "mindset"),
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

/** The review of one trade, or null. Beneath this uid, so no other owner's is reachable. */
export async function getReview(uid: string, tradeId: string): Promise<TradeReview | null> {
  if (!isSafeId(tradeId)) return null;

  const doc = await reviewsCollection(uid).doc(tradeId).get();
  if (!doc.exists) return null;

  try {
    return toReview(doc.id, doc.data() ?? {});
  } catch (error) {
    if (!(error instanceof MalformedReviewError)) throw error;
    // Document id and field name only — never a value, never the uid.
    console.error(`[reviews] malformed document ${doc.id}: ${error.message}`);
    throw error;
  }
}

/**
 * Writes the review of one trade, creating it or replacing it in place.
 *
 * expectedRevision is the revision the caller read its editing basis from, or null when
 * they believe there is no review yet. Both are checked against what is actually there:
 * a null against an existing review is two tabs racing to write the first one, and a
 * number against a higher one is a stale form. Neither silently wins.
 *
 * The trade is read in the same transaction and must exist beneath this uid. That is
 * what stops a review being filed against somebody else's trade id, or against a trade
 * that has just been deleted — there is no ownership field to check because ownership
 * is the path, and a review whose trade is not there would be an orphan by construction.
 */
export async function saveReview(
  uid: string,
  tradeId: string,
  draft: ReviewDraft,
  expectedRevision: number | null,
): Promise<void> {
  if (!isSafeId(tradeId)) throw new MalformedReviewError("Unsafe identifier.");
  if (expectedRevision !== null && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)) {
    throw new ReviewConflictError("A valid editing revision is required.");
  }
  const normalized = normalizeDraft(draft);

  await getAdminDb().runTransaction(async (transaction) => {
    const tradeRef = tradesCollection(uid).doc(tradeId);
    const reviewRef = reviewsCollection(uid).doc(tradeId);

    // Both reads before either write, as Firestore requires.
    const trade = await transaction.get(tradeRef);
    const existing = await transaction.get(reviewRef);

    if (!trade.exists) {
      throw new ReviewTradeMissingError("That trade no longer exists.");
    }

    const now = new Date().toISOString();

    if (!existing.exists) {
      if (expectedRevision !== null) {
        throw new ReviewConflictError("That review has been removed. Reload before saving.");
      }
      transaction.create(reviewRef, { ...fields(normalized), revision: 1, createdAt: now, updatedAt: now });
      return;
    }

    const stored = toReview(existing.id, existing.data() ?? {});
    if (expectedRevision === null) {
      throw new ReviewConflictError("This trade has already been reviewed. Reload before saving.");
    }
    if (stored.revision !== expectedRevision) {
      throw new ReviewConflictError("This review changed since it was read. Reload before saving.");
    }
    if (!Number.isSafeInteger(stored.revision + 1)) {
      throw new ReviewConflictError("Review revision exhausted.");
    }

    /*
     * set, not update: the review is replaced whole, so clearing a reflection field
     * removes it rather than leaving yesterday's answer behind a blank box. createdAt is
     * carried across because this is the same review, however many times it is rewritten.
     */
    transaction.set(reviewRef, {
      ...fields(normalized),
      revision: stored.revision + 1,
      createdAt: stored.createdAt,
      updatedAt: now,
    });
  });
}

/** Keep the repository safe when it is called outside the Server Action as well. */
function normalizeDraft(draft: ReviewDraft): ReviewDraft {
  const source = draft as unknown;
  if (typeof source !== "object" || source === null || Array.isArray(source)) {
    throw new MalformedReviewError("Review draft is invalid.");
  }
  const value = source as Record<string, unknown>;
  const checked = validateReviewInput({
    adherence: value.adherence,
    execution: value.execution,
    factors: value.factors,
    wentWell: value.wentWell === null ? "" : value.wentWell,
    differently: value.differently === null ? "" : value.differently,
    mindset: value.mindset === null ? "" : value.mindset,
  });
  if (!checked.ok) throw new MalformedReviewError("Review draft is invalid.");
  return checked.draft;
}

function fields(draft: ReviewDraft) {
  return {
    adherence: draft.adherence,
    execution: draft.execution,
    factors: draft.factors,
    wentWell: draft.wentWell,
    differently: draft.differently,
    mindset: draft.mindset,
  };
}

/**
 * Removes a trade's review as part of deleting the trade.
 *
 * A write inside the caller's transaction rather than a call of its own, so the trade
 * and its review leave together. An unconditional delete needs no read: deleting a
 * document that is not there is not an error, and a review nobody wrote is the ordinary
 * case rather than an exception.
 *
 * This is the only deletion Vertsai performs. There is no Delete review action, because
 * a review is a trader's account of their own trading and editing is how an account is
 * corrected — the one thing that removes it is removing the trade it is about.
 */
export function deleteReviewInTransaction(
  transaction: FirebaseFirestore.Transaction,
  uid: string,
  tradeId: string,
): void {
  if (!isSafeId(tradeId)) throw new MalformedReviewError("Unsafe identifier.");
  transaction.delete(reviewsCollection(uid).doc(tradeId));
}
