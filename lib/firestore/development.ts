import "server-only";
import { randomUUID } from "node:crypto";

import { getAdminDb } from "@/lib/firestore/admin";
import {
  BASELINE_TRADES,
  DEVELOPMENT_STATES,
  MAX_CLOSING_NOTE,
  MAX_DEVELOPMENT_TITLE,
  applyDelta,
  boundaryDay,
  buildBaseline,
  countsToward,
  developmentDelta,
  emptyCounters,
  isHit,
  isNoDelta,
  scopeAdmits,
  staleCounters,
  parseMeasure,
  parseScope,
  readDevelopment,
  type Baseline,
  type BaselineCandidate,
  type BaselineWindow,
  type BoundaryAccount,
  type ReviewFacts,
  type Development,
  type DevelopmentCounters,
  type DevelopmentOrigin,
  type DevelopmentDraft,
  type DevelopmentReading,
  type DevelopmentState,
  type Measure,
  type DevelopmentScope,
} from "@/lib/trading/development";
import { isExactInstant } from "@/lib/trading/executions";
import { isCoherentFactorSet } from "@/lib/trading/insights";
import {
  isAdherence,
  isExecutionQuality,
  isReviewFactor,
  type ReviewFactor,
} from "@/lib/trading/review";
import { isDayBoundaryMinutes, isTimezone } from "@/lib/trading/timezone";

/**
 * Where a trader's Development is kept, and what may move it.
 *
 * users/{uid}/development/{id}   — the records themselves, immutable once closed
 * users/{uid}/developmentState/active — { developmentId, claimedAt }
 *
 * ─── The claim is the invariant ────────────────────────────────────────────────────
 *
 * "One active Development" is not a rule this file remembers to check. It is a document
 * that either exists or does not, and starting one where there is nothing active is
 * `transaction.create()` against it: Firestore evaluates the `exists: false` precondition
 * on the server, so two tabs that both read "nothing active" and both commit cannot both
 * win. One create lands and the other is rejected by the database, not by a comparison
 * somebody wrote out here.
 *
 * A read-then-write check would be the ordinary version of this and would be wrong in the
 * ordinary way — the window between the read and the write is exactly where a
 * double-clicked button lives. The `dayRollupGeneration` pointer takes the same posture,
 * and so does the trade importer's fingerprint.
 *
 * ─── The one case a precondition alone cannot settle ───────────────────────────────
 *
 * A claim naming a record that is gone, or one that has already ended, is not a trader
 * working on something — it is a pointer to nothing. Left as an absolute precondition it
 * would be a dead end with no way out from inside the product: the page reads it as
 * nothing active, so there is nothing to close, and every attempt to start is refused by
 * a claim no action can release.
 *
 * So a claim in that state is taken over rather than obeyed. That is still not a
 * read-then-write race: the claim and the record it names are both read inside the
 * transaction, so a commit that would land after either of them changed is aborted by
 * Firestore and retried against what is actually there. A claim naming a live active
 * record is never taken over, and a record that cannot be read is not taken over either —
 * that is corruption to be surfaced, not routed around.
 *
 * ─── Why the claim is not a field on the Development ───────────────────────────────
 *
 * Because a uniqueness constraint has to live somewhere only one document can be. An
 * `active: true` field would need a query to enforce, and a query cannot be a
 * precondition — nothing stops two documents from both setting it. Keeping the claim in
 * its own fixed path makes the constraint structural, and the record of what the trader
 * is working on stays a plain document with no coordination duty.
 *
 * The claim holds nothing but the id and when it was taken. Everything about the
 * Development itself lives on the Development, so there is no second copy to drift.
 */

export class MalformedDevelopmentError extends Error {}
export class DevelopmentConflictError extends Error {}
export class DevelopmentMissingError extends Error {}

const ACTIVE_CLAIM = "active";

function isSafeId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

function developmentCollection(uid: string) {
  if (!isSafeId(uid)) throw new MalformedDevelopmentError("Unsafe identifier.");
  return getAdminDb().collection("users").doc(uid).collection("development");
}

function claimRef(uid: string) {
  if (!isSafeId(uid)) throw new MalformedDevelopmentError("Unsafe identifier.");
  return getAdminDb().collection("users").doc(uid).collection("developmentState").doc(ACTIVE_CLAIM);
}

function bad(field: string): never {
  throw new MalformedDevelopmentError(`invalid or missing field: ${field}`);
}

/* ────────────────────────────────────────────────────────────────── reading ───── */

function readWindow(value: unknown): BaselineWindow {
  if (typeof value !== "object" || value === null || Array.isArray(value)) bad("baseline.window");
  const held = value as Record<string, unknown>;

  const count = (field: string): number => {
    const held2 = held[field];
    if (!Number.isSafeInteger(held2) || (held2 as number) < 0) bad(`baseline.window.${field}`);
    return held2 as number;
  };
  const day = (field: string): string | null => {
    const held2 = held[field];
    if (held2 === null || held2 === undefined) return null;
    if (typeof held2 !== "string") bad(`baseline.window.${field}`);
    return held2;
  };

  if (typeof held.truncated !== "boolean") bad("baseline.window.truncated");
  if (!Array.isArray(held.boundaries)) bad("baseline.window.boundaries");

  const boundaries = held.boundaries.map((entry) => {
    if (typeof entry !== "object" || entry === null) bad("baseline.window.boundaries");
    const row = entry as Record<string, unknown>;
    if (!isSafeId(row.accountId) || typeof row.boundaryDay !== "string") {
      bad("baseline.window.boundaries");
    }
    return { accountId: row.accountId, boundaryDay: row.boundaryDay };
  });

  return {
    tradesRead: count("tradesRead"),
    reviewsRead: count("reviewsRead"),
    truncated: held.truncated,
    oldestTradingDay: day("oldestTradingDay"),
    newestTradingDay: day("newestTradingDay"),
    boundaries,
  };
}

/**
 * The frozen baseline, or the recorded absence of one.
 *
 * Refused rather than repaired when it cannot be read whole. This figure is half of a
 * comparison a trader will be shown about their own practice, and a partially recovered
 * "before" would carry exactly the confidence of an intact one — the argument readFactors
 * makes about a damaged factor set, applied to the number it would be compared against.
 */
function readBaseline(value: unknown): Baseline | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object" || Array.isArray(value)) bad("baseline");
  const held = value as Record<string, unknown>;

  if (!isExactInstant(held.capturedAt)) bad("baseline.capturedAt");
  if (!Number.isSafeInteger(held.of) || (held.of as number) < 0) bad("baseline.of");
  const window = readWindow(held.window);

  if (held.state === "insufficient") {
    return { state: "insufficient", of: held.of as number, window, capturedAt: held.capturedAt };
  }
  if (held.state !== "measured") bad("baseline.state");

  if (!Number.isSafeInteger(held.hits) || (held.hits as number) < 0) bad("baseline.hits");
  if ((held.hits as number) > (held.of as number)) bad("baseline.hits");

  return {
    state: "measured",
    hits: held.hits as number,
    of: held.of as number,
    window,
    capturedAt: held.capturedAt,
  };
}

function readCounters(value: unknown): DevelopmentCounters | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object" || Array.isArray(value)) bad("counters");
  const held = value as Record<string, unknown>;

  if (typeof held.generation !== "string" || held.generation === "") bad("counters.generation");
  for (const field of ["seq", "reviewsSince", "hitsSince"] as const) {
    if (!Number.isSafeInteger(held[field]) || (held[field] as number) < 0) bad(`counters.${field}`);
  }
  if ((held.hitsSince as number) > (held.reviewsSince as number)) bad("counters.hitsSince");
  if (held.stale !== undefined && typeof held.stale !== "boolean") bad("counters.stale");

  return {
    generation: held.generation,
    seq: held.seq as number,
    reviewsSince: held.reviewsSince as number,
    hitsSince: held.hitsSince as number,
    /* Absent means never marked, which is every counter written before the marker existed. */
    stale: held.stale === true,
  };
}

/**
 * Where a Development came from, read tolerantly in one direction only.
 *
 * ─── Why an unknown kind is not a refusal ──────────────────────────────────────────
 *
 * This is the one field a future build is expected to widen. A record written by a newer
 * deploy and read by an older one would otherwise throw, and the page a trader depends on
 * would go down during the minutes a rollback takes. An origin this build does not
 * recognise is read as `declared`: the record is still theirs, still measured, still
 * comparable — only the account of how it began is lost, and losing that is survivable in
 * a way that losing the page is not.
 *
 * The tolerance runs one way. A `proposed` origin whose evidence cannot be read whole is
 * refused, because a half-read justification is worse than no justification: it would put
 * counts on screen that nothing produced.
 */
function readOrigin(value: unknown): DevelopmentOrigin {
  if (typeof value !== "object" || value === null || Array.isArray(value)) bad("origin");
  const held = value as { kind?: unknown; evidence?: unknown };

  if (held.kind !== "proposed") return { kind: "declared" };

  const evidence = held.evidence;
  if (typeof evidence !== "object" || evidence === null || Array.isArray(evidence)) {
    bad("origin.evidence");
  }
  const e = evidence as Record<string, unknown>;

  const count = (field: string): number => {
    const held2 = e[field];
    if (!Number.isSafeInteger(held2) || (held2 as number) < 0) bad(`origin.evidence.${field}`);
    return held2 as number;
  };
  const day = (field: string): string | null => {
    const held2 = e[field];
    if (held2 === null || held2 === undefined) return null;
    if (typeof held2 !== "string") bad(`origin.evidence.${field}`);
    return held2;
  };

  if (typeof e.measureKey !== "string" || e.measureKey === "") bad("origin.evidence.measureKey");
  if (!isSafeId(e.originAccountId)) bad("origin.evidence.originAccountId");
  if (typeof e.truncated !== "boolean") bad("origin.evidence.truncated");
  if (!isExactInstant(e.proposedAt)) bad("origin.evidence.proposedAt");
  if (!isExactInstant(e.acceptedAt)) bad("origin.evidence.acceptedAt");
  if (!Number.isSafeInteger(e.policyVersion)) bad("origin.evidence.policyVersion");

  return {
    kind: "proposed",
    evidence: {
      measureKey: e.measureKey,
      originAccountId: e.originAccountId,
      observations: count("observations"),
      occurrences: count("occurrences"),
      tradingDays: count("tradingDays"),
      weeks: count("weeks"),
      occurrenceWeeks: count("occurrenceWeeks"),
      oldestTradingDay: day("oldestTradingDay"),
      newestTradingDay: day("newestTradingDay"),
      truncated: e.truncated,
      proposedAt: e.proposedAt,
      acceptedAt: e.acceptedAt,
      policyVersion: e.policyVersion as number,
    },
  };
}

/**
 * One stored Development, or a refusal.
 *
 * Strict in the way getReview is strict and for the same reason: this hands a trader back
 * their own commitment, and a value quietly reinterpreted here would be a history they
 * never wrote. Nothing this file writes can produce one.
 */
function toDevelopment(id: string, data: FirebaseFirestore.DocumentData): Development {
  const title = data.title;
  if (typeof title !== "string" || title === "" || title.trim() !== title) bad("title");
  if (title.length > MAX_DEVELOPMENT_TITLE) bad("title");

  const origin = readOrigin(data.origin);

  /*
   * parseMeasure separates the two nulls that matter: `undefined` is a value this build
   * cannot read, and `null` is a trader who declared something Vertsai does not measure.
   * A stored measure that no longer parses is refused rather than downgraded into the
   * second, which would silently convert a measured Development into an unmeasured one
   * and leave its counters describing nothing.
   */
  const measure = parseMeasure(data.measure === undefined ? null : data.measure);
  if (measure === undefined) bad("measure");

  const scope = parseScope(data.scope);
  if (scope === undefined) bad("scope");

  if (!isExactInstant(data.startedAt)) bad("startedAt");
  if (!isExactInstant(data.createdAt)) bad("createdAt");
  if (!isExactInstant(data.updatedAt)) bad("updatedAt");

  if (!DEVELOPMENT_STATES.includes(data.state as DevelopmentState)) bad("state");
  const state = data.state as DevelopmentState;

  if (state === "active") {
    if (data.closedAt !== null && data.closedAt !== undefined) bad("closedAt");
  } else if (!isExactInstant(data.closedAt)) {
    bad("closedAt");
  }

  const closingNote = data.closingNote;
  if (closingNote !== null && closingNote !== undefined) {
    if (typeof closingNote !== "string" || closingNote === "" || closingNote.trim() !== closingNote) {
      bad("closingNote");
    }
    if (closingNote.length > MAX_CLOSING_NOTE) bad("closingNote");
  }

  if (!Number.isSafeInteger(data.revision) || (data.revision as number) < 1) bad("revision");

  const counters = readCounters(data.counters);
  /*
   * The counters exist because a measure exists. One without the other is not a smaller
   * truth — it is an aggregate counting something nobody named, or a measure with no
   * record of what has happened since, and neither can be compared against a baseline.
   */
  if (measure === null && counters !== null) bad("counters");
  if (measure !== null && state === "active" && counters === null) bad("counters");

  return {
    id,
    title,
    origin,
    measure,
    scope,
    startedAt: data.startedAt,
    baseline: readBaseline(data.baseline),
    counters,
    state,
    closedAt: state === "active" ? null : (data.closedAt as string),
    closingNote: typeof closingNote === "string" ? closingNote : null,
    revision: data.revision as number,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  };
}

function fields(development: Development): Record<string, unknown> {
  return {
    title: development.title,
    origin: development.origin,
    measure: development.measure,
    scope: development.scope,
    startedAt: development.startedAt,
    baseline: development.baseline,
    counters: development.counters,
    state: development.state,
    closedAt: development.closedAt,
    closingNote: development.closingNote,
    revision: development.revision,
    createdAt: development.createdAt,
    updatedAt: development.updatedAt,
  };
}

/* ────────────────────────────────────────────────────────────────── the read ───── */

/** What the Development page is built from: the record, and what it currently supports. */
export interface CurrentDevelopment {
  development: Development;
  /** Null for a Development Vertsai does not measure. Never a substitute figure. */
  reading: DevelopmentReading | null;
}

/**
 * What the trader is working on now, or nothing.
 *
 * Two flat document reads and no query: the claim names an id, the id is a path. Cost
 * does not grow with how long the trader has been using Vertsai, which is the whole point
 * of keeping the running counts on the document rather than deriving them from a window.
 *
 * A claim pointing at a document that is not there, or at one that is no longer active, is
 * reported as nothing active rather than as an error. That state is recoverable by
 * starting again, and a trader locked out of their own Development page by a dangling
 * pointer would have no way to reach the thing that would clear it.
 */
export async function readCurrentDevelopment(uid: string): Promise<CurrentDevelopment | null> {
  const claim = await claimRef(uid).get();
  if (!claim.exists) return null;

  const developmentId = claim.data()?.developmentId;
  if (!isSafeId(developmentId)) return null;

  const doc = await developmentCollection(uid).doc(developmentId).get();
  if (!doc.exists) return null;

  const development = readOrRefuse(doc);
  if (development.state !== "active") return null;

  return { development, reading: readDevelopment(development) };
}

/**
 * One stored Development, or a refusal that names the document.
 *
 * Refusing rather than repairing is the posture getReview takes, and for the same reason:
 * both hand a trader their own record back, and a value quietly reinterpreted would be a
 * history they never wrote. The id and the field name are logged so the fault is findable;
 * the values never are.
 *
 * The write paths take the opposite decision on purpose — see readActiveDevelopment. There
 * the Development is a summary of something the trader is in the middle of saving, and
 * losing a summary is recoverable while refusing their write is not.
 */
function readOrRefuse(doc: FirebaseFirestore.DocumentSnapshot): Development {
  try {
    return toDevelopment(doc.id, doc.data() ?? {});
  } catch (error) {
    if (!(error instanceof MalformedDevelopmentError)) throw error;
    // Document id and field name only — never a value, never the uid.
    console.error(`[development] malformed document ${doc.id}: ${error.message}`);
    throw error;
  }
}

/** One Development by id, whatever state it is in. Beneath this uid, so no other's. */
export async function getDevelopment(uid: string, id: string): Promise<Development | null> {
  if (!isSafeId(id)) return null;

  const doc = await developmentCollection(uid).doc(id).get();
  return doc.exists ? readOrRefuse(doc) : null;
}

/**
 * The one Development this trader ended most recently, or nothing.
 *
 * ─── Deliberately one, and deliberately thin ───────────────────────────────────────
 *
 * Not a history, not an archive, and not the beginning of one. It exists for a single
 * product reason: closing a Development frees the claim, so without this the record a trader
 * has just spent six weeks on vanishes the moment they finish it. One record answers that;
 * a list would be Phase 5F arriving early and without the context it needs.
 *
 * ─── Why this needs no index and no second field ───────────────────────────────────
 *
 * Firestore orders null before every other value, so descending on `closedAt` puts the
 * active record — whose `closedAt` is an explicit null — last, and the newest close first.
 * One document, served by the automatic single-field index. Filtering on `state` instead
 * would have meant a composite index for a query that runs on an otherwise empty screen.
 *
 * Every record this file writes carries `closedAt`, so none is skipped for want of the
 * field. The state is checked on the way out rather than in the query: a trader with one
 * active Development and nothing finished gets that record back, and gets nothing instead.
 */
export async function readRecentlyEnded(uid: string): Promise<Development | null> {
  const snapshot = await developmentCollection(uid).orderBy("closedAt", "desc").limit(1).get();

  const doc = snapshot.docs[0];
  if (!doc) return null;

  const development = readOrRefuse(doc);
  return development.state === "active" ? null : development;
}

/* ───────────────────────────────────────────────────────────────── starting ───── */

/**
 * Whether the database refused a write because the document was already there.
 *
 * ALREADY_EXISTS is status 6. Matched on the code where the Admin SDK provides one and on
 * the message otherwise, because this is the signal the whole one-active invariant rests
 * on and mistaking it for an unknown failure would turn a losing race into a 500.
 */
function isAlreadyExists(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const held = error as { code?: unknown; message?: unknown };
  if (held.code === 6 || held.code === "already-exists") return true;
  return typeof held.message === "string" && /already exists/i.test(held.message);
}

/**
 * Begins a Development, and claims the trader's single active slot in the same commit.
 *
 * The baseline is computed before the transaction and passed in, because capturing it is a
 * bounded read over hundreds of trades and their reviews — far outside what a transaction
 * should hold open, and safe outside it precisely because the figure is frozen. A baseline
 * a second or two older than the commitment describes the same history; nothing written
 * between the read and the commit can be evidence about a period that had not begun.
 *
 * Either both documents land or neither does. A Development with no claim would be
 * invisible to the page that reads it; a claim with no Development would block the trader
 * from starting anything at all.
 */
export async function startDevelopment(
  uid: string,
  draft: DevelopmentDraft,
  baseline: Baseline | null,
  startedAt: string = new Date().toISOString(),
): Promise<Development> {
  const collection = developmentCollection(uid);

  if (typeof draft.title !== "string" || draft.title.trim() !== draft.title || draft.title === "") {
    throw new MalformedDevelopmentError("invalid or missing field: title");
  }
  if (draft.title.length > MAX_DEVELOPMENT_TITLE) {
    throw new MalformedDevelopmentError("invalid or missing field: title");
  }
  if (!isExactInstant(startedAt)) {
    throw new MalformedDevelopmentError("invalid or missing field: startedAt");
  }

  const measure = parseMeasure(draft.measure);
  if (measure === undefined) throw new MalformedDevelopmentError("invalid or missing field: measure");
  const scope = parseScope(draft.scope);
  if (scope === undefined) throw new MalformedDevelopmentError("invalid or missing field: scope");

  /*
   * A baseline is a claim about what the record said before a measure. Without a measure
   * there is nothing it could be a baseline of, so accepting one would store a figure no
   * reading can ever use — and every counter beside it would be counting nothing.
   */
  if (measure === null && baseline !== null) {
    throw new MalformedDevelopmentError("invalid or missing field: baseline");
  }

  const ref = collection.doc();
  const development: Development = {
    id: ref.id,
    title: draft.title,
    origin: { kind: "declared" },
    measure,
    scope,
    startedAt,
    baseline,
    counters: measure === null ? null : emptyCounters(randomUUID()),
    state: "active",
    closedAt: null,
    closingNote: null,
    revision: 1,
    createdAt: startedAt,
    updatedAt: startedAt,
  };

  const claim = claimRef(uid);

  try {
    await getAdminDb().runTransaction(async (transaction) => {
      const held = await transaction.get(claim);

      /*
       * The ordinary path: nothing claimed, so the claim is created. The server's
       * `exists: false` precondition settles the race between two tabs, and the read
       * above settles it a second time — a concurrent create aborts this transaction
       * rather than being overwritten by it.
       */
      if (!held.exists) {
        transaction.create(claim, { developmentId: ref.id, claimedAt: startedAt });
        transaction.create(ref, fields(development));
        return;
      }

      const heldId = held.data()?.developmentId;
      if (isSafeId(heldId)) {
        const named = await transaction.get(developmentCollection(uid).doc(heldId));
        /*
         * Read strictly. A record that cannot be parsed is not a record that has ended,
         * and quietly starting a second Development beside it would orphan whatever it
         * actually holds.
         */
        if (named.exists && readOrRefuse(named).state === "active") {
          throw new DevelopmentConflictError("You are already working on something.");
        }
      }

      // A claim pointing at nothing. Taken over, not obeyed.
      transaction.set(claim, { developmentId: ref.id, claimedAt: startedAt });
      transaction.create(ref, fields(development));
    });
  } catch (error) {
    if (isAlreadyExists(error)) {
      throw new DevelopmentConflictError("You are already working on something.");
    }
    throw error;
  }

  return development;
}

/* ────────────────────────────────────────────────── keeping the count true ───── */

/**
 * The active Development, read inside somebody else's transaction.
 *
 * Every write that can change what a review says, or which day a trade belongs to, has to
 * move this count in the same commit that moves the evidence. Anything else — a queue, a
 * trigger, a nightly job — is a window in which the page shows a figure that disagrees
 * with the reviews beneath it, and a trader who saw the disagreement would be right.
 *
 * Split into a read half and a write half because Firestore requires every read in a
 * transaction to precede every write. Callers take this before their own first write and
 * apply it after their last read.
 *
 * ─── What it costs, and when ───────────────────────────────────────────────────────
 *
 * One document read for the claim. A second only if something is actually active. A
 * trader with nothing running pays one read on a review save and nothing else, and a
 * trader with an unmeasured Development pays two and no writes.
 */
export interface TrackedDevelopment {
  ref: FirebaseFirestore.DocumentReference;
  development: Development;
}

export async function readActiveDevelopment(
  transaction: FirebaseFirestore.Transaction,
  uid: string,
): Promise<TrackedDevelopment | null> {
  const claim = await transaction.get(claimRef(uid));
  if (!claim.exists) return null;

  const developmentId = claim.data()?.developmentId;
  if (!isSafeId(developmentId)) return null;

  const ref = developmentCollection(uid).doc(developmentId);
  const doc = await transaction.get(ref);
  if (!doc.exists) return null;

  let development: Development;
  try {
    development = toDevelopment(doc.id, doc.data() ?? {});
  } catch (error) {
    if (!(error instanceof MalformedDevelopmentError)) throw error;
    /*
     * A Development that cannot be read must not stop a trader saving a reflection. The
     * review is the thing they came to write; the count is a summary of it. Losing the
     * summary is recoverable by a rebuild, and refusing the write is not recoverable at
     * all — so this is the one place the strict reader is caught rather than propagated.
     */
    console.error(`[development] malformed document ${doc.id}: ${error.message}`);
    return null;
  }

  return development.state === "active" ? { ref, development } : null;
}

/** One review as the counters see it: what it says, and which account places it. */
export interface EvidenceSide {
  facts: ReviewFacts;
  account: BoundaryAccount;
}

/**
 * Moves the running count by exactly what this write changed.
 *
 * Both sides are passed rather than a description of the change, so the delta is derived
 * from the same function for every path: creating a review, editing one, deleting a trade,
 * or moving a trade onto a different trading day are all "what it was, and what it now
 * is". There is no per-caller arithmetic to get subtly different.
 *
 * ─── Why the boundary is derived here ──────────────────────────────────────────────
 *
 * From each side's own account, so a trade that moved between accounts is measured against
 * the cut that actually applies to it. This is also what makes a historical import inert:
 * the trade's trading day decides, not the moment the review was typed, so importing
 * February's trades in October adds nothing to a count that began in September.
 */
export function applyDevelopmentDelta(
  transaction: FirebaseFirestore.Transaction,
  tracked: TrackedDevelopment | null,
  change: { before: EvidenceSide | null; after: EvidenceSide | null },
): void {
  if (!tracked) return;

  const { development, ref } = tracked;
  const { measure, scope, counters } = development;
  if (measure === null || counters === null) return;

  const place = (side: EvidenceSide | null) =>
    side === null
      ? null
      : { facts: side.facts, boundaryDay: boundaryDay(development.startedAt, side.account) };

  const delta = developmentDelta(measure, scope, place(change.before), place(change.after));
  if (isNoDelta(delta)) return;

  const next = applyDelta(counters, delta);

  /*
   * update, not set: only the counters are in the write, so a delta cannot disturb the
   * measure, the scope, the boundary or the baseline even by accident. The revision is
   * deliberately left alone — a running count moving is not an edit the trader made, and
   * bumping it would invalidate the form they have open for no reason.
   */
  transaction.update(ref, {
    counters: next ?? staleCounters(counters),
    updatedAt: new Date().toISOString(),
  });
}

/** What a measure can read off a stored review, for the paths that hold one already. */
export function reviewFactsFrom(
  accountId: string,
  tradingDay: string,
  data: FirebaseFirestore.DocumentData,
): ReviewFacts | null {
  return readFacts(accountId, tradingDay, data);
}

/** An account reduced to what placing a review against a boundary needs. */
export function boundaryAccountFrom(
  id: string,
  data: FirebaseFirestore.DocumentData,
): BoundaryAccount | null {
  if (!isTimezone(data.timezone) || !isDayBoundaryMinutes(data.dayBoundaryMinutes)) return null;
  return { id, timezone: data.timezone, dayBoundaryMinutes: data.dayBoundaryMinutes };
}

/** Whether a review would currently count toward the active Development. Read-only. */
export function wouldCount(tracked: TrackedDevelopment, side: EvidenceSide): boolean {
  return countsToward(tracked.development.scope, {
    facts: side.facts,
    boundaryDay: boundaryDay(tracked.development.startedAt, side.account),
  });
}

/* ───────────────────────────────────────────────────────────── the baseline ───── */

/**
 * The accounts a scope can draw evidence from, reduced to what a boundary needs.
 *
 * An account whose timezone or day boundary cannot be read yields no boundary at all, and
 * buildBaseline then counts none of its trades. That is the conservative direction: a cut
 * guessed from a default would silently reclassify a stretch of a trader's history as
 * "before" or "since" on the strength of a field this code could not parse.
 *
 * FROZEN_AFTER_FIRST_TRADE already freezes both fields once an account owns a trade, so
 * for every account that can contribute, the answer derived here cannot drift afterwards.
 */
async function boundaryAccounts(
  uid: string,
  scope: DevelopmentScope,
): Promise<BoundaryAccount[]> {
  const collection = getAdminDb().collection("users").doc(uid).collection("accounts");

  const docs =
    scope.kind === "account"
      ? [await collection.doc(scope.accountId).get()]
      : (await collection.get()).docs;

  const boundaries: BoundaryAccount[] = [];
  for (const doc of docs) {
    if (!doc.exists) continue;
    const data = doc.data() ?? {};
    if (!isTimezone(data.timezone) || !isDayBoundaryMinutes(data.dayBoundaryMinutes)) continue;
    boundaries.push({
      id: doc.id,
      timezone: data.timezone,
      dayBoundaryMinutes: data.dayBoundaryMinutes,
    });
  }
  return boundaries;
}

/**
 * A stored factor answer, or null where there is not one that can be trusted whole.
 *
 * The same rule readFactors applies in the Insights repository, and for the same reason:
 * the persisted array is one answer to one question, so an unreadable element refuses the
 * whole answer rather than being quietly dropped from it. Half an answer counted as a
 * whole one would understate how often a trader names the thing they are working on —
 * which is exactly the figure the baseline exists to fix in place.
 */
function readFactors(value: unknown): readonly ReviewFactor[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every((factor) => isReviewFactor(factor))) return null;
  const factors = value as readonly ReviewFactor[];
  return isCoherentFactorSet(factors) ? factors : null;
}

/**
 * What a measure can read off one stored review, or nothing readable at all.
 *
 * Tolerant in the way the Insights reader is tolerant: a review whose adherence or
 * execution cannot be read is not evidence, but one with an unreadable factor list still
 * carries what the trader said about the other two. Each measure reads its own field, so
 * a fault in one costs only the measures that depend on it.
 */
function readFacts(
  accountId: string,
  tradingDay: string,
  data: FirebaseFirestore.DocumentData,
): ReviewFacts | null {
  if (!isAdherence(data.adherence) || !isExecutionQuality(data.execution)) return null;
  return {
    accountId,
    tradingDay,
    adherence: data.adherence,
    execution: data.execution,
    factors: readFactors(data.factors),
  };
}

/**
 * What the record said before a Development began.
 *
 * ─── Why this runs outside the transaction ─────────────────────────────────────────
 *
 * It is a bounded read over up to BASELINE_TRADES trades and their reviews — far more
 * than a transaction should hold open, and safe outside one precisely because the answer
 * is frozen the moment it is written. Nothing committed between this read and the start
 * can be evidence about a period that had not begun.
 *
 * ─── Why the same ceiling as Insights ──────────────────────────────────────────────
 *
 * Because it is the same kind of claim. Phase 4A reads the most recent four hundred trades
 * and says so rather than implying a lifetime; a baseline that scanned further would be
 * making a stronger claim about history than any other figure in Vertsai. The window is
 * frozen alongside the number, so a trader who imports years of history afterwards can see
 * exactly what their "before" was drawn from instead of wondering why it did not move.
 *
 * Returns null for a Development with no measure. There is nothing for a baseline to be a
 * baseline of, and inventing one would be the proxy this domain refuses to invent.
 */
export async function captureBaseline(
  uid: string,
  draft: Pick<DevelopmentDraft, "measure" | "scope">,
  startedAt: string,
): Promise<Baseline | null> {
  const measure = parseMeasure(draft.measure);
  if (measure === undefined) throw new MalformedDevelopmentError("invalid or missing field: measure");

  const scope = parseScope(draft.scope);
  if (scope === undefined) throw new MalformedDevelopmentError("invalid or missing field: scope");
  if (!isExactInstant(startedAt)) {
    throw new MalformedDevelopmentError("invalid or missing field: startedAt");
  }

  /*
   * An account scope is settled here, before anything is started, and for both measured
   * and unmeasured Developments. A scope naming an account this trader does not own — or
   * one whose boundary cannot be derived — would not fail: it would succeed and then
   * count nothing, for ever, with no reason a trader could see. Refusing at the moment of
   * commitment is the only point at which that is still a correctable mistake.
   *
   * A trader-wide scope needs no such check, so an unmeasured one reads nothing at all.
   */
  const scoped = scope.kind === "account" ? await boundaryAccounts(uid, scope) : null;
  if (scoped !== null && scoped.length === 0) {
    throw new MalformedDevelopmentError("invalid or missing field: scope");
  }

  if (measure === null) return null;

  const db = getAdminDb();
  const accounts = scoped ?? (await boundaryAccounts(uid, scope));
  const boundaries = accounts.map((account) => ({
    accountId: account.id,
    boundaryDay: boundaryDay(startedAt, account),
  }));

  /*
   * Newest trading day first, then cut at the boundary. Scoping to one account uses the
   * (accountId, tradingDay) index the Insights read already relies on; a trader-wide
   * baseline needs no composite index at all, because ordering on one field is served by
   * the automatic single-field index.
   */
  const trades = db.collection("users").doc(uid).collection("trades");
  const query =
    scope.kind === "account" ? trades.where("accountId", "==", scope.accountId) : trades;
  const snapshot = await query.orderBy("tradingDay", "desc").limit(BASELINE_TRADES).get();

  const rows = snapshot.docs
    .map((doc) => {
      const data = doc.data() ?? {};
      return {
        id: doc.id,
        accountId: typeof data.accountId === "string" ? data.accountId : "",
        tradingDay: typeof data.tradingDay === "string" ? data.tradingDay : "",
      };
    })
    .filter((row) => row.accountId !== "" && row.tradingDay !== "" && scopeAdmits(scope, row.accountId));

  const reviews = db.collection("users").doc(uid).collection("reviews");
  const fetched = rows.length === 0
    ? []
    : await db.getAll(...rows.map((row) => reviews.doc(row.id)));

  const held = new Map(
    fetched.filter((doc) => doc.exists).map((doc) => [doc.id, doc.data() ?? {}] as const),
  );

  const candidates: BaselineCandidate[] = rows.map((row) => {
    const data = held.get(row.id);
    return {
      accountId: row.accountId,
      tradingDay: row.tradingDay,
      facts: data === undefined ? null : readFacts(row.accountId, row.tradingDay, data),
    };
  });

  return buildBaseline(
    measure,
    scope,
    candidates,
    boundaries,
    snapshot.size >= BASELINE_TRADES,
    startedAt,
  );
}

/**
 * Captures the baseline and begins the Development — the ordinary way in.
 *
 * Kept as one call so no caller can start a measured Development without one, which would
 * be a running count with nothing to compare it against and no record of why.
 */
export async function declareDevelopment(
  uid: string,
  draft: DevelopmentDraft,
  startedAt: string = new Date().toISOString(),
): Promise<Development> {
  const baseline = await captureBaseline(uid, draft, startedAt);
  return startDevelopment(uid, draft, baseline, startedAt);
}

/* ───────────────────────────────────────────────────────────── the rebuild ───── */

/**
 * How the rebuild walks the window, and how many times it will try to publish.
 *
 * Borrowed from the day rollups deliberately: this is the same problem — recounting an
 * aggregate from its source while writes keep arriving — and two sets of numbers for one
 * idea is how two ideas of "a page" drift apart.
 */
const PAGE_SIZE = 500;
const REBUILD_ATTEMPTS = 3;

export class DevelopmentRebuildConflictError extends Error {}

/**
 * Recounts what has happened since the boundary, from the reviews themselves.
 *
 * ─── When this is needed ───────────────────────────────────────────────────────────
 *
 * When a delta could not be applied without producing something that is not a count. That
 * should not happen, and if it does the aggregate is wrong by an amount no further
 * arithmetic can discover — so the counters are marked and this is the only thing that
 * clears the mark.
 *
 * ─── Why this is not the ordinary path ─────────────────────────────────────────────
 *
 * Because it reads the whole window rather than one document, and the window grows with
 * how long the trader has been practising. The delta is what makes Development affordable;
 * this is what makes it recoverable.
 *
 * ─── What it reads, and what it deliberately does not ──────────────────────────────
 *
 * Trades from the earliest boundary day onward, paged, and their reviews in batches. It
 * never walks a trader's whole history: the floor is the earliest cut any account in scope
 * has, so everything before the commitment is excluded by the query rather than by a
 * filter after the fact.
 *
 * The query is trader-wide even for an account-scoped Development, and the scope is applied
 * to the rows. That reads a few of the trader's other trades from the same period, and it
 * needs no composite index that does not already exist — a new index to save a handful of
 * reads on a path that runs when something has already gone wrong would be the wrong trade.
 *
 * ─── Why it can only publish over what it started from ─────────────────────────────
 *
 * The counters carry a generation and a monotonic sequence. A rebuild notes both before it
 * scans and refuses to publish if either has moved, because a delta that landed while it
 * was counting may or may not be in what it counted. It retries rather than overwriting,
 * which is the same posture the day rollups take toward their own pointer.
 */
export async function rebuildDevelopmentCounters(
  uid: string,
  developmentId: string,
): Promise<{ reviewsSince: number; hitsSince: number }> {
  if (!isSafeId(developmentId)) throw new MalformedDevelopmentError("Unsafe identifier.");

  const db = getAdminDb();
  const ref = developmentCollection(uid).doc(developmentId);

  for (let attempt = 0; attempt < REBUILD_ATTEMPTS; attempt += 1) {
    const snapshot = await ref.get();
    if (!snapshot.exists) throw new DevelopmentMissingError("That Development no longer exists.");

    const development = toDevelopment(snapshot.id, snapshot.data() ?? {});
    /*
     * A closed record is finished evidence. Recounting one would rewrite what a trader
     * was shown when they ended it, which is the same thing freezing the baseline exists
     * to prevent — so the repair is refused rather than applied to history.
     */
    if (development.state !== "active") {
      throw new DevelopmentConflictError("That Development has already ended.");
    }
    const { measure, scope, counters } = development;
    if (measure === null || counters === null) {
      throw new MalformedDevelopmentError("There is nothing here to count.");
    }

    const from = counters;
    const accounts = await boundaryAccounts(uid, scope);
    const cut = new Map(
      accounts.map((account) => [account.id, boundaryDay(development.startedAt, account)]),
    );

    /*
     * The earliest cut any account in scope has. A trader whose accounts genuinely
     * disagree about which day it is gets the earliest of their boundaries as the query
     * floor, and each account's own cut is then applied to the rows — so no account's
     * evidence is missed and none of it is misfiled.
     */
    const floor = [...cut.values()].sort()[0];
    if (floor === undefined) {
      return publishRebuild(db, ref, from, { reviewsSince: 0, hitsSince: 0 });
    }

    const trades = db.collection("users").doc(uid).collection("trades");
    const reviews = db.collection("users").doc(uid).collection("reviews");

    let cursor: FirebaseFirestore.QueryDocumentSnapshot | null = null;
    let reviewsSince = 0;
    let hitsSince = 0;

    for (;;) {
      let page = trades
        .where("tradingDay", ">=", floor)
        .orderBy("tradingDay")
        .orderBy("__name__")
        .limit(PAGE_SIZE);
      if (cursor) page = page.startAfter(cursor);

      const docs = (await page.get()).docs;
      if (docs.length === 0) break;

      const rows = docs
        .map((doc) => {
          const data = doc.data() ?? {};
          return {
            id: doc.id,
            accountId: typeof data.accountId === "string" ? data.accountId : "",
            tradingDay: typeof data.tradingDay === "string" ? data.tradingDay : "",
          };
        })
        .filter((row) => {
          if (row.accountId === "" || row.tradingDay === "") return false;
          if (!scopeAdmits(scope, row.accountId)) return false;
          const day = cut.get(row.accountId);
          return day !== undefined && row.tradingDay >= day;
        });

      if (rows.length > 0) {
        const held = await db.getAll(...rows.map((row) => reviews.doc(row.id)));
        for (const [index, doc] of held.entries()) {
          if (!doc.exists) continue;
          const row = rows[index];
          const facts = readFacts(row.accountId, row.tradingDay, doc.data() ?? {});
          if (facts === null) continue;
          reviewsSince += 1;
          if (isHit(measure, facts)) hitsSince += 1;
        }
      }

      cursor = docs[docs.length - 1];
      if (docs.length < PAGE_SIZE) break;
    }

    try {
      return await publishRebuild(db, ref, from, { reviewsSince, hitsSince });
    } catch (error) {
      if (error instanceof DevelopmentRebuildConflictError && attempt + 1 < REBUILD_ATTEMPTS) continue;
      throw error;
    }
  }

  throw new DevelopmentRebuildConflictError("The count kept changing while it was being rebuilt.");
}

/**
 * Publishes a recount, but only over the counters it was started from.
 *
 * A fresh generation and a sequence back at zero, because these counts were not reached by
 * adding to the old ones and nothing should be able to mistake them for a continuation of
 * that series. The old generation is what a concurrent delta would have been writing
 * against, so a delta that lands after this cannot be applied to numbers it never read.
 */
async function publishRebuild(
  db: FirebaseFirestore.Firestore,
  ref: FirebaseFirestore.DocumentReference,
  from: DevelopmentCounters,
  counted: { reviewsSince: number; hitsSince: number },
): Promise<{ reviewsSince: number; hitsSince: number }> {
  await db.runTransaction(async (transaction) => {
    const current = await transaction.get(ref);
    if (!current.exists) throw new DevelopmentMissingError("That Development no longer exists.");

    const development = toDevelopment(current.id, current.data() ?? {});
    /*
     * Checked again at the moment of publication. A trader who ended this while the scan
     * was running has closed a record with the figures they saw; retrying would not help,
     * because it will still be closed — so this refuses outright rather than as a race.
     */
    if (development.state !== "active") {
      throw new DevelopmentConflictError("That Development has already ended.");
    }
    const held = development.counters;
    if (held === null) throw new MalformedDevelopmentError("There is nothing here to count.");

    if (held.generation !== from.generation || held.seq !== from.seq) {
      throw new DevelopmentRebuildConflictError(
        "Reviews changed while the count was being rebuilt.",
      );
    }

    transaction.update(ref, {
      counters: {
        generation: `r${randomUUID().replaceAll("-", "")}`,
        seq: 0,
        reviewsSince: counted.reviewsSince,
        hitsSince: counted.hitsSince,
        stale: false,
      },
      updatedAt: new Date().toISOString(),
    });
  });

  return counted;
}

/* ────────────────────────────────────────────────────────────────── closing ───── */

/** How a Development ends. Both are ordinary; neither is a failure. */
export type ClosingState = Exclude<DevelopmentState, "active">;

/**
 * Ends the active Development and releases the claim, in one commit.
 *
 * ─── Why both, or neither ──────────────────────────────────────────────────────────
 *
 * A closed Development whose claim survived would leave the trader unable to start
 * anything, with nothing on the page to explain why. A released claim whose Development
 * stayed active would let a second one begin beside it. The pair is the invariant, so the
 * pair is one transaction.
 *
 * ─── Why a closed record never moves again ─────────────────────────────────────────
 *
 * What a trader committed to, what the record said beforehand and what happened after are
 * the whole content of a finished Development. Reopening one would mean either resuming
 * counters against a boundary the trader has already stopped practising from, or silently
 * recapturing a baseline — and the second is the thing freezing exists to prevent. Ending
 * is therefore final, and starting again is starting something new, with its own boundary.
 */
export async function closeDevelopment(
  uid: string,
  developmentId: string,
  closing: { state: ClosingState; closingNote?: string | null; expectedRevision: number },
): Promise<void> {
  if (!isSafeId(developmentId)) throw new MalformedDevelopmentError("Unsafe identifier.");
  if (closing.state !== "completed" && closing.state !== "retired") {
    throw new MalformedDevelopmentError("invalid or missing field: state");
  }
  if (!Number.isSafeInteger(closing.expectedRevision) || closing.expectedRevision < 1) {
    throw new DevelopmentConflictError("A valid editing revision is required.");
  }

  const note = typeof closing.closingNote === "string" ? closing.closingNote.trim() : "";
  if (note.length > MAX_CLOSING_NOTE) {
    throw new MalformedDevelopmentError("invalid or missing field: closingNote");
  }

  const ref = developmentCollection(uid).doc(developmentId);
  const claim = claimRef(uid);

  await getAdminDb().runTransaction(async (transaction) => {
    // Both reads before either write, as Firestore requires.
    const doc = await transaction.get(ref);
    const held = await transaction.get(claim);

    if (!doc.exists) throw new DevelopmentMissingError("That Development no longer exists.");

    const existing = toDevelopment(doc.id, doc.data() ?? {});
    if (existing.state !== "active") {
      throw new DevelopmentConflictError("That Development has already ended.");
    }
    if (existing.revision !== closing.expectedRevision) {
      throw new DevelopmentConflictError("This changed since it was read. Reload before saving.");
    }
    if (!Number.isSafeInteger(existing.revision + 1)) {
      throw new DevelopmentConflictError("Revision exhausted.");
    }

    const closedAt = new Date().toISOString();

    /*
     * update, not set, and that is the whole guarantee.
     *
     * Ending a Development changes five fields. Writing the other nine back — even copied
     * faithfully from what was just read — would put the measure, the scope, the boundary
     * and the baseline into the payload of a write that has no business naming them, and
     * would leave "they did not change" resting on the care of whoever next edits this
     * function. Checking afterwards that they had not moved would be no better: the check
     * would compare a rebuilt document against the document it was built from, which is a
     * tautology dressed as a guard.
     *
     * Naming only what ends makes the frozen fields unreachable from here by construction,
     * the same way renameDevelopment and the delta are. There is nothing left to check.
     */
    transaction.update(ref, {
      state: closing.state,
      closedAt,
      closingNote: note === "" ? null : note,
      revision: existing.revision + 1,
      updatedAt: closedAt,
    });

    /*
     * Released only when it is still this Development's. A claim naming something else is
     * not this transaction's to clear: deleting it would hand the trader's single slot
     * away from whatever legitimately holds it.
     */
    if (held.exists && held.data()?.developmentId === developmentId) {
      transaction.delete(claim);
    }
  });
}

/* ─────────────────────────────────────────────────────────────── renaming ───── */

/**
 * Rewords an active Development.
 *
 * The title is the one thing a trader may change while running, because it is the only
 * field the measurement does not depend on — the counters are counted against the measure,
 * the scope and the boundary, and the baseline is what those produced. Letting the words
 * improve while everything they are checked against stays put is the whole distinction
 * FROZEN_WHILE_ACTIVE draws.
 */
export async function renameDevelopment(
  uid: string,
  developmentId: string,
  title: string,
  expectedRevision: number,
): Promise<void> {
  if (!isSafeId(developmentId)) throw new MalformedDevelopmentError("Unsafe identifier.");

  const trimmed = typeof title === "string" ? title.trim() : "";
  if (trimmed === "" || trimmed.length > MAX_DEVELOPMENT_TITLE) {
    throw new MalformedDevelopmentError("invalid or missing field: title");
  }
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
    throw new DevelopmentConflictError("A valid editing revision is required.");
  }

  const ref = developmentCollection(uid).doc(developmentId);

  await getAdminDb().runTransaction(async (transaction) => {
    const doc = await transaction.get(ref);
    if (!doc.exists) throw new DevelopmentMissingError("That Development no longer exists.");

    const existing = toDevelopment(doc.id, doc.data() ?? {});
    if (existing.state !== "active") {
      throw new DevelopmentConflictError("That Development has already ended.");
    }
    if (existing.revision !== expectedRevision) {
      throw new DevelopmentConflictError("This changed since it was read. Reload before saving.");
    }
    if (!Number.isSafeInteger(existing.revision + 1)) {
      throw new DevelopmentConflictError("Revision exhausted.");
    }

    /*
     * update, not set: a rewording touches one field, so nothing frozen is even in the
     * write. That is a stronger guarantee than checking a rebuilt document, because there
     * is no rebuilt document for a bug to get wrong.
     */
    transaction.update(ref, {
      title: trimmed,
      revision: existing.revision + 1,
      updatedAt: new Date().toISOString(),
    });
  });
}

export type { Development, DevelopmentReading, Measure, DevelopmentScope };
