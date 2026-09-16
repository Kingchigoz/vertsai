import "server-only";
import { randomUUID } from "node:crypto";

import { getAdminDb } from "@/lib/firestore/admin";
import {
  MAX_REVIEW_TEXT,
  NO_FACTORS,
  isAdherence,
  isExecutionQuality,
  isReviewFactor,
  isReviewedSetup,
  orderFactors,
  storedSetupContext,
  UNKNOWN_SETUP,
  validateReviewInput,
  type ReviewDraft,
  type ReviewedSetup,
  type ReviewFactor,
  type StoredSetupContext,
  type TradeReview,
} from "@/lib/trading/review";
import { isExactInstant } from "@/lib/trading/executions";
import {
  applyDevelopmentDelta,
  boundaryAccountFrom,
  readActiveDevelopment,
  reviewFactsFrom,
  type EvidenceSide,
} from "@/lib/firestore/development";

/**
 * Renders the stored context onto a document, preserving which of the states it is.
 *
 * ─── Why unknown is written down rather than left out ──────────────────────────────
 *
 * Omitting the field would make this review indistinguishable from one written before
 * provenance existed, and those are the only reviews the inference path may act on. A
 * trade repaired months later would then hand a setup to an answer that was given while
 * Vertsai could see nothing trustworthy — historical uncertainty quietly upgraded into
 * certainty by an edit to a different document.
 *
 * So absence is reserved for reviews that genuinely predate capture, and everything this
 * code writes says what it found, including that it found nothing it could trust. An
 * unreadable value is recorded the same way for the same reason: dropping the field is
 * the one outcome that is not merely lossy but wrong.
 */
function setupFields(context: StoredSetupContext): { reviewedSetup?: ReviewedSetup | null | string } {
  switch (context.state) {
    case "absent":
      return {};
    case "none":
      return { reviewedSetup: null };
    case "setup":
      return { reviewedSetup: context.setup };
    case "unknown":
    case "unreadable":
      return { reviewedSetup: UNKNOWN_SETUP };
  }
}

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

  /*
   * Four states, preserved exactly: an object is the setup the answer was about, null is
   * a recorded answer about having no setup, the sentinel is a recorded finding that it
   * could not be established, and absent is a review written before any of this was
   * kept. None of them collapses into another — each is a different thing to know.
   *
   * A fifth possibility is rejected outright. A present-but-unparseable value is refused
   * here for the same reason a malformed adherence is: this boundary returns one trader's
   * own record to them, and quietly reinterpreting a value it cannot read would hand back
   * a history that was never written. Nothing Vertsai writes can produce one.
   */
  const context = storedSetupContext(data);
  if (context.state === "unreadable") bad("reviewedSetup");

  return {
    tradeId,
    revision: data.revision,
    setupContext: context,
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

/**
 * What the trade says about a review being written against it.
 *
 * Read off the trade document already fetched in the transaction, and validated shallowly
 * rather than through toTrade(): a corrupt field elsewhere on the trade should not stop a
 * trader saving a reflection about how they executed it.
 *
 * ─── Three answers, and the third is not the first ─────────────────────────────────
 *
 * A trade with no setup gives `none`, which is recorded as a null — the trader really was
 * asked about their own plan. A trade with a readable link gives that link. A trade whose
 * link is present but cannot be read gives `unknown`, which is written down as such.
 *
 * Collapsing the third into the first is the failure this distinction exists to prevent.
 * "There was no setup" is a specific claim about what the trader was asked, and deriving
 * it from data Vertsai could not parse would be inventing history rather than recording
 * the absence of it. The trade domain already takes this position — toSetupLink() refuses
 * a link naming a setup without its revision rather than reading it as no setup — and
 * this is the same rule applied where the review is written.
 */
function reviewContext(
  data: FirebaseFirestore.DocumentData,
): { accountId: string | null; context: StoredSetupContext } {
  const accountId = typeof data.accountId === "string" && data.accountId !== "" ? data.accountId : null;
  const setup: unknown = data.setup;

  const context: StoredSetupContext =
    setup === undefined || setup === null
      ? { state: "none" }
      : isReviewedSetup(setup)
        ? { state: "setup", setup: { setupId: setup.setupId, revision: setup.revision } }
        : { state: "unknown" };

  return { accountId, context };
}

/**
 * Marks this account's review-derived figures as out of date.
 *
 * Insights are cached on a key built from an account's mutation tokens, so a trader who
 * reviews a trade and opens Insights sees the answer they just gave rather than a figure
 * from before it. The trade path already keeps `tradeMutationToken`; this is its
 * counterpart for the review side, and the two invalidate independently.
 *
 * A merge-set rather than an update: update() throws on a missing document, and saving a
 * reflection must never fail over a cache token. It also makes an account written before
 * this field existed valid without a migration.
 *
 * The value is a nonce, not a counter. Two concurrent writes each produce a fresh one and
 * the last wins — there is nothing to lose or decrement, and any value the reader has not
 * seen invalidates correctly.
 */
function touchReviewedAccount(
  transaction: FirebaseFirestore.Transaction,
  account: { ref: FirebaseFirestore.DocumentReference } | null,
): void {
  if (!account) return;
  transaction.set(account.ref, { reviewMutationToken: randomUUID() }, { merge: true });
}

/**
 * The account this review's evidence belongs to, if it is really there.
 *
 * The snapshot comes back rather than only the reference, because the same read already
 * holds the timezone and day boundary a Development needs to place this review against
 * its boundary. Fetching it twice would cost a second read for a fact already in hand.
 *
 * Read inside the transaction and only then written to. A merge-set creates the document
 * when it is missing, so touching an id that no account answers to would leave a thing in
 * the accounts collection holding nothing but a cache token — a half-account conjured out
 * of a stale or malformed trade, which every reader of that collection would then have to
 * defend itself against.
 *
 * An account that exists but predates the field is the ordinary case and merges cleanly.
 */
async function reviewedAccount(
  transaction: FirebaseFirestore.Transaction,
  uid: string,
  accountId: string | null,
): Promise<{ ref: FirebaseFirestore.DocumentReference; data: FirebaseFirestore.DocumentData } | null> {
  if (!accountId || !isSafeId(accountId)) return null;

  const ref = getAdminDb().collection("users").doc(uid).collection("accounts").doc(accountId);
  const snapshot = await transaction.get(ref);
  return snapshot.exists ? { ref, data: snapshot.data() ?? {} } : null;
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

    /*
     * Both taken from the trade, which is authoritative for each: the account a review's
     * evidence belongs to, and the playbook context the answer was about. Neither is
     * accepted from the caller, and neither is stored on the review as a mirror of
     * something the trade owns — the account is not stored here at all.
     */
    const { accountId, context: tradeContext } = reviewContext(trade.data() ?? {});

    const account = await reviewedAccount(transaction, uid, accountId);

    /*
     * The last reads. A trader's running count has to move in the same commit as the
     * evidence it counts, or the Development page would show a figure that disagrees with
     * the reviews beneath it until something else happened to correct it.
     */
    const tracked = await readActiveDevelopment(transaction, uid);

    /*
     * The trade's own trading day, which is what places this review relative to a
     * boundary. Taken from the trade because the trade owns it — a review written today
     * about a trade dated in February is evidence about February, and must not count
     * toward a commitment made in September.
     */
    const tradingDay = typeof (trade.data() ?? {}).tradingDay === "string"
      ? ((trade.data() ?? {}).tradingDay as string)
      : "";
    const boundaryAccount =
      account && accountId ? boundaryAccountFrom(accountId, account.data) : null;

    const side = (data: FirebaseFirestore.DocumentData | null): EvidenceSide | null => {
      if (!boundaryAccount || !accountId || tradingDay === "" || data === null) return null;
      const facts = reviewFactsFrom(accountId, tradingDay, data);
      return facts === null ? null : { facts, account: boundaryAccount };
    };

    const before = side(existing.exists ? (existing.data() ?? {}) : null);

    // Everything below this line writes.
    const now = new Date().toISOString();

    if (!existing.exists) {
      if (expectedRevision !== null) {
        throw new ReviewConflictError("That review has been removed. Reload before saving.");
      }
      const written = fields(normalized, tradeContext);
      transaction.create(reviewRef, {
        ...written,
        revision: 1,
        createdAt: now,
        updatedAt: now,
      });
      touchReviewedAccount(transaction, account);
      applyDevelopmentDelta(transaction, tracked, { before, after: side(written) });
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
     *
     * ─── Why the context comes from the review and not the trade ───────────────────
     *
     * An edit rewrites what the trader now says about how they executed. It does not
     * re-ask which setup they were answering about, and it must not answer that question
     * on their behalf with whatever the trade happens to name today.
     *
     * A trade reviewed against Setup A and later refiled to Setup B still holds an answer
     * about A. Recomputing the context on every save would quietly reassign that answer to
     * B the next time a typo was fixed in the notes — destroying the one record of what
     * the trader was actually asked, which is the entire reason this field exists. So the
     * stored context is carried across verbatim, including its absence.
     *
     * Re-reviewing the current setup would be a different action, with its own name and
     * its own question put to the trader. There is no such action, and until there is,
     * nothing here may perform one silently.
     */
    const written = fields(normalized, storedSetupContext(existing.data() ?? {}));
    transaction.set(reviewRef, {
      ...written,
      revision: stored.revision + 1,
      createdAt: stored.createdAt,
      updatedAt: now,
    });
    touchReviewedAccount(transaction, account);
    applyDevelopmentDelta(transaction, tracked, { before, after: side(written) });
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

function fields(draft: ReviewDraft, context: StoredSetupContext) {
  return {
    /*
     * What the adherence answer was about. Captured from the trade when the review is
     * first written and never recomputed afterwards — see saveReview.
     */
    ...setupFields(context),
    adherence: draft.adherence,
    execution: draft.execution,
    factors: draft.factors,
    wentWell: draft.wentWell,
    differently: draft.differently,
    mindset: draft.mindset,
  };
}

/**
 * A trade's stored review, read inside the caller's transaction, or nothing.
 *
 * Raw, and deliberately: the caller is a trade write that needs to know what the review
 * says only so a Development's running count can follow the trade's day, its account, or
 * its removal. toReview()'s strictness is right for handing a trader their own record back
 * and wrong here, where an unreadable review must cost its own evidence and never an edit.
 */
export async function readReviewInTransaction(
  transaction: FirebaseFirestore.Transaction,
  uid: string,
  tradeId: string,
): Promise<FirebaseFirestore.DocumentData | null> {
  if (!isSafeId(tradeId)) return null;
  const doc = await transaction.get(reviewsCollection(uid).doc(tradeId));
  return doc.exists ? (doc.data() ?? {}) : null;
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
