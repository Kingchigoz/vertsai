import "server-only";
import { randomUUID } from "node:crypto";

import { getAdminDb } from "@/lib/firestore/admin";
import { isMarket } from "@/lib/trading/markets";
import { isExactInstant } from "@/lib/trading/executions";
import {
  EMPTY_SETUP_DETAILS,
  MAX_SETUP_LABEL,
  MAX_SETUP_NOTES,
  MAX_SETUP_DESCRIPTION,
  MAX_SETUP_TAG,
  MAX_SETUP_TYPE,
  MAX_SETUP_TAGS,
  RULE_SECTIONS,
  emptyRules,
  isSetupTimeframe,
  normaliseLabel,
  isRuleId,
  isSetupDirection,
  isSetupId,
  isSetupStatus,
  freezeSetup,
  sameSetupDefinition,
  type Setup,
  type SetupDetails,
  type SetupDraft,
  type SetupRevision,
  type SetupRule,
  type SetupRules,
  type SetupStatus,
} from "@/lib/trading/playbook";

/**
 * Setup storage.
 *
 * users/{uid}/setups/{setupId}, beneath the owner exactly as trades and accounts are.
 * Every function takes the uid first and builds its path from it, so there is no query
 * here — correct or buggy — that can read across traders. The uid is never accepted
 * from a request; callers take it from the verified session cookie.
 *
 * ─── Why the rules live in the setup document ──────────────────────────────────────
 *
 * They are small, they are always read together, and they are edited as a set: a
 * reorder is a change to the whole list, not to one row. Kept in the document, that is
 * one atomic write and there is no window in which the sections disagree about their
 * own order. A subcollection would buy paging nobody needs and cost consistency
 * everybody does.
 *
 * What the rules do carry is an id each, generated here and never rewritten. The text
 * is a label a trader will reword; the id is what anything else will point at.
 *
 * ─── What a later phase will want ──────────────────────────────────────────────────
 *
 * Trades will eventually name the setup they belong to, and the review will want to
 * know which definition was in force at the time. Two decisions keep that open without
 * building any of it now: the setup id is stable for the life of the record, and
 * `revision` moves on every edit — so a trade can later store {setupId, revision} and a
 * snapshot collection can be added beneath a setup without migrating anything that
 * exists.
 */
export class MalformedSetupError extends Error {}
export class SetupConflictError extends Error {}
export class SetupInUseError extends Error {}

function setupsCollection(uid: string) {
  if (!isSafeId(uid)) throw new MalformedSetupError("Unsafe identifier.");
  return getAdminDb().collection("users").doc(uid).collection("setups");
}

/** The canonical rule, which the pure domain also needs. Defined once, in playbook.ts. */
export function isSafeId(value: unknown): value is string {
  return isSetupId(value);
}

function bad(field: string): never {
  throw new MalformedSetupError(`invalid or missing field: ${field}`);
}

/**
 * Rebuilds a typed setup from an untyped document.
 *
 * Nothing here has a default that carries meaning. A setup read back with the wrong
 * market or a missing direction would be a different setup, and a rule that lost its id
 * would break whatever comes to point at it — so malformed documents fail the read
 * rather than arriving quietly repaired.
 */
function toSetup(id: string, data: FirebaseFirestore.DocumentData): Setup {
  const text = (value: unknown, field: string): string => {
    if (typeof value !== "string" || value.trim() === "") bad(field);
    return value;
  };

  if (!isMarket(data.market)) bad("market");
  if (!isSetupDirection(data.direction)) bad("direction");
  if (!isSetupStatus(data.status)) bad("status");
  if (typeof data.revision !== "number" || !Number.isSafeInteger(data.revision) || data.revision < 1) {
    bad("revision");
  }

  const description = data.description;
  if (description !== null && description !== undefined && typeof description !== "string") {
    bad("description");
  }

  const archivedAt = data.archivedAt;
  if (archivedAt !== null && archivedAt !== undefined && typeof archivedAt !== "string") {
    bad("archivedAt");
  }

  return {
    id,
    revision: data.revision,
    name: text(data.name, "name"),
    market: data.market,
    direction: data.direction,
    description: typeof description === "string" && description !== "" ? description : null,
    status: data.status,
    rules: toRules(data.rules),
    createdAt: text(data.createdAt, "createdAt"),
    updatedAt: text(data.updatedAt, "updatedAt"),
    archivedAt: typeof archivedAt === "string" ? archivedAt : null,
    details: toDetails(data),
    favorite: data.favorite === true,
  };
}

/**
 * The Playbook's descriptive fields, read forgivingly.
 *
 * Unlike the definition above, nothing here is load-bearing for a trade: a setup saved
 * before these fields existed simply has none, and a value that no longer fits the
 * vocabulary is dropped rather than failing the whole read. Losing a tag is recoverable;
 * losing a setup that trades still point at is not.
 */
function toDetails(data: FirebaseFirestore.DocumentData): SetupDetails {
  const label = (value: unknown): string | null => {
    const text = normaliseLabel(value);
    return text === "" || text.length > MAX_SETUP_LABEL ? null : text;
  };
  const tags = (value: unknown): string[] =>
    (Array.isArray(value) ? value : [])
      .map(normaliseLabel)
      .filter((tag) => tag !== "" && tag.length <= MAX_SETUP_LABEL)
      .slice(0, MAX_SETUP_TAGS);
  const notes = typeof data.notes === "string" ? data.notes.slice(0, MAX_SETUP_NOTES) : "";

  return {
    setupType: label(data.setupType),
    tradingStyle: label(data.tradingStyle),
    timeframes: (Array.isArray(data.timeframes) ? data.timeframes : []).filter(isSetupTimeframe),
    bestConditions: tags(data.bestConditions),
    avoidWhen: tags(data.avoidWhen),
    notes: notes.trim() === "" ? null : notes,
  };
}

/**
 * The stored form of the descriptive fields: flat, so they stay queryable later.
 *
 * The repository refuses a setup type over MAX_SETUP_TYPE itself, so no caller that skips
 * validation can store one. Reading stays forgiving (see toDetails): older, longer types
 * are still read as they are.
 */
function detailFields(details: SetupDetails): Record<string, unknown> {
  if (details.setupType !== null && details.setupType.length > MAX_SETUP_TYPE) {
    throw new MalformedSetupError(`Setup type is longer than ${MAX_SETUP_TYPE} characters.`);
  }
  if ([...details.bestConditions, ...details.avoidWhen].some((tag) => tag.length > MAX_SETUP_TAG)) {
    throw new MalformedSetupError(`A condition tag is longer than ${MAX_SETUP_TAG} characters.`);
  }
  return {
    setupType: details.setupType,
    tradingStyle: details.tradingStyle,
    timeframes: details.timeframes,
    bestConditions: details.bestConditions,
    avoidWhen: details.avoidWhen,
    notes: details.notes,
  };
}

function toRules(value: unknown): SetupRules {
  const rules = emptyRules();
  if (typeof value !== "object" || value === null) return rules;

  const source = value as Record<string, unknown>;
  for (const section of RULE_SECTIONS) {
    const list = source[section];
    if (list === undefined || list === null) continue;
    if (!Array.isArray(list)) bad(`rules.${section}`);

    for (const entry of list) {
      if (typeof entry !== "object" || entry === null) bad(`rules.${section}`);
      const rule = entry as Record<string, unknown>;
      if (!isRuleId(rule.id)) bad(`rules.${section}.id`);
      if (typeof rule.text !== "string" || rule.text.trim() === "") bad(`rules.${section}.text`);
      rules[section].push({ id: rule.id, text: rule.text });
    }
  }

  return rules;
}

/**
 * Gives every rule an identity before it is stored.
 *
 * A rule arriving without one is new; a rule arriving with one is the same rule, however
 * much its wording changed. That is the whole point of storing an id: the words are a
 * label, and a trader who rewrites a rule has clarified it rather than replaced it.
 */
function withRuleIds(rules: SetupRules): SetupRules {
  const assigned = emptyRules();
  // Unique across the whole setup, not merely within a section: anything that later
  // points at a rule points at one setup's rule, and two matches would be ambiguous.
  const seen = new Set<string>();

  for (const section of RULE_SECTIONS) {
    for (const rule of rules[section]) {
      // A duplicated id would make two rules indistinguishable to anything pointing at
      // one of them, so a repeat is treated as a new rule rather than trusted.
      const id = isRuleId(rule.id) && !seen.has(rule.id) ? rule.id : randomUUID();
      seen.add(id);
      assigned[section].push({ id, text: rule.text });
    }
  }
  return assigned;
}

function ruleFields(rules: SetupRules): Record<string, SetupRule[]> {
  const fields: Record<string, SetupRule[]> = {};
  for (const section of RULE_SECTIONS) fields[section] = rules[section];
  return fields;
}

/* ──────────────────────────────────────────────────────────────── reads ───── */

export interface SetupQuery {
  status?: SetupStatus;
}

/**
 * A trader's setups, newest first.
 *
 * Always rooted at one uid, so the widest possible read is still one trader's own
 * playbook. A playbook is a handful of setups by nature — this is not paged, and if one
 * ever grows past a few hundred that is the moment to add it rather than now.
 */
export async function listSetups(uid: string, query: SetupQuery = {}): Promise<Setup[]> {
  let ref: FirebaseFirestore.Query = setupsCollection(uid);
  if (query.status) ref = ref.where("status", "==", query.status);

  const snapshot = await ref.get();

  return snapshot.docs
    .map((doc) => toSetup(doc.id, doc.data()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

export async function getSetup(uid: string, setupId: string): Promise<Setup | null> {
  if (!isSafeId(setupId)) return null;

  const doc = await setupsCollection(uid).doc(setupId).get();
  if (!doc.exists) return null;

  try {
    return toSetup(doc.id, doc.data() ?? {});
  } catch (error) {
    if (!(error instanceof MalformedSetupError)) throw error;
    // Document id and field name only — never a value, never the uid.
    console.error(`[setups] malformed document ${doc.id}: ${error.message}`);
    throw error;
  }
}

/* ─────────────────────────────────────────────────────────── mutations ───── */

/** A description over the limit is refused here too, whatever the caller validated. */
function refuseLongDescription(draft: SetupDraft) {
  if (draft.description !== null && draft.description.length > MAX_SETUP_DESCRIPTION) {
    throw new MalformedSetupError(`Description is longer than ${MAX_SETUP_DESCRIPTION} characters.`);
  }
}

export async function createSetup(uid: string, draft: SetupDraft): Promise<string> {
  refuseLongDescription(draft);
  const ref = setupsCollection(uid).doc();
  const now = new Date().toISOString();

  await ref.set({
    revision: 1,
    name: draft.name,
    market: draft.market,
    direction: draft.direction,
    description: draft.description,
    status: "active" satisfies SetupStatus,
    rules: ruleFields(withRuleIds(draft.rules)),
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    ...detailFields(draft.details ?? EMPTY_SETUP_DETAILS),
    favorite: false,
  });

  return ref.id;
}

/**
 * Edits a setup in place.
 *
 * The identity never moves: the same document, the same id, one higher revision. A
 * trader renaming a setup or reordering its rules has not made a second setup, and
 * anything that later points at this one must still find it.
 *
 * expectedRevision is the revision the caller read its editing basis from. If the setup
 * has moved since, the write is refused rather than allowed to overwrite work the
 * caller never saw.
 *
 * status, createdAt and archivedAt are deliberately not writable here. Retiring a setup
 * is its own deliberate act, not something an edit form can do by omission.
 */
export async function updateSetup(
  uid: string,
  setupId: string,
  draft: SetupDraft,
  expectedRevision: number,
): Promise<void> {
  if (!isSafeId(setupId)) throw new MalformedSetupError("Unsafe identifier.");
  refuseLongDescription(draft);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
    throw new SetupConflictError("A valid editing revision is required.");
  }

  await getAdminDb().runTransaction(async (transaction) => {
    const ref = setupsCollection(uid).doc(setupId);
    const doc = await transaction.get(ref);
    if (!doc.exists) throw new MalformedSetupError("Setup not found.");

    const existing = toSetup(doc.id, doc.data() ?? {});
    if (existing.revision !== expectedRevision) {
      throw new SetupConflictError("Setup changed since it was read. Reload before editing.");
    }
    if (!Number.isSafeInteger(existing.revision + 1)) {
      throw new SetupConflictError("Setup revision exhausted.");
    }

    transaction.update(ref, {
      revision: existing.revision + 1,
      name: draft.name,
      market: draft.market,
      direction: draft.direction,
      description: draft.description,
      rules: ruleFields(withRuleIds(draft.rules)),
      updatedAt: new Date().toISOString(),
      // Only when the form sent them: an edit that never showed these fields keeps them.
      ...(draft.details ? detailFields(draft.details) : {}),
    });
  });
}

/**
 * Stars a setup, or clears the star.
 *
 * Deliberately outside the revision: a star is how the trader files the setup, not what
 * the setup says, so it must not make an edit form opened in another tab refuse to save,
 * and it must not freeze a new definition for the next trade filed under it. Nor does it
 * move updatedAt, which is what "recently updated" sorts by.
 */
export async function setSetupFavorite(
  uid: string,
  setupId: string,
  favorite: boolean,
): Promise<void> {
  if (!isSafeId(setupId)) throw new MalformedSetupError("Unsafe identifier.");

  await getAdminDb().runTransaction(async (transaction) => {
    const ref = setupsCollection(uid).doc(setupId);
    const doc = await transaction.get(ref);
    if (!doc.exists) throw new MalformedSetupError("Setup not found.");
    transaction.update(ref, { favorite: favorite === true });
  });
}

/**
 * Retires a setup, or brings it back.
 *
 * Archiving is not a soft delete waiting to become a hard one. It is a statement about
 * the present — this is not something I trade now — and the record stays whole because
 * it is still the explanation for every trade taken with it.
 *
 * The revision moves with it, so a form opened before the archive cannot save over it
 * without noticing.
 */
export async function setSetupStatus(
  uid: string,
  setupId: string,
  status: SetupStatus,
): Promise<void> {
  if (!isSafeId(setupId)) throw new MalformedSetupError("Unsafe identifier.");
  if (!isSetupStatus(status)) throw new MalformedSetupError("Unknown status.");

  await getAdminDb().runTransaction(async (transaction) => {
    const ref = setupsCollection(uid).doc(setupId);
    const doc = await transaction.get(ref);
    if (!doc.exists) throw new MalformedSetupError("Setup not found.");

    const existing = toSetup(doc.id, doc.data() ?? {});
    if (existing.status === status) return;

    const now = new Date().toISOString();
    transaction.update(ref, {
      status,
      revision: existing.revision + 1,
      archivedAt: status === "archived" ? now : null,
      updatedAt: now,
    });
  });
}

/**
 * Removes a setup permanently.
 *
 * Deliberately not the ordinary way to retire one — archiving is. This exists for a
 * setup created by mistake, and the action layer is what insists on the confirmation.
 *
 * The examples and now-unneeded frozen revisions beneath it are removed by the caller.
 * Firestore does not delete a document's subcollections, and object storage cannot join
 * this transaction.
 */
export async function deleteSetup(uid: string, setupId: string): Promise<void> {
  if (!isSafeId(setupId)) throw new MalformedSetupError("Unsafe identifier.");

  await getAdminDb().runTransaction(async (transaction) => {
    const ref = setupsCollection(uid).doc(setupId);
    const doc = await transaction.get(ref);
    if (!doc.exists) return;

    /*
     * This read belongs in the same transaction as the delete. An action-layer count
     * is useful copy for the confirmation screen, but it cannot close the gap in which
     * a Trade associates this setup after the count and before the delete. Firestore's
     * serializable transaction retry makes the empty result part of this commit's
     * basis, so either the association wins and deletion is refused, or deletion wins
     * and the association retries against a missing setup.
     */
    const usage = getAdminDb()
      .collection("users")
      .doc(uid)
      .collection("trades")
      .where("setup.setupId", "==", setupId)
      .limit(1);
    const usedBy = await transaction.get(usage);
    if (!usedBy.empty) {
      throw new SetupInUseError("This setup is still referenced by a Trade.");
    }

    transaction.delete(ref);
  });
}

/**
 * The setups a trade may be filed under.
 *
 * Every active one, plus whichever the trade already uses even if that has since been
 * archived. Archiving says "I do not trade this now"; it does not say "this trade was
 * never it", so an old trade keeps its entry and the edit form keeps showing it. No
 * other archived setup is offered.
 */
export async function listAssignableSetups(
  uid: string,
  currentSetupId?: string | null,
): Promise<Setup[]> {
  const active = await listSetups(uid, { status: "active" });
  if (!currentSetupId || active.some((setup) => setup.id === currentSetupId)) return active;

  const current = await getSetup(uid, currentSetupId).catch(() => null);
  return current ? [...active, current] : active;
}

/* ──────────────────────────────────────────────────────── frozen revisions ───── */

/**
 * users/{uid}/setups/{setupId}/revisions/{revision}
 *
 * The extension point Phase 3A left open, now used. A trade names {setupId, revision};
 * this is where that revision's actual words are kept, so the pair still means something
 * after the setup has been edited eight more times.
 */
function revisionsCollection(uid: string, setupId: string) {
  if (!isSafeId(setupId)) throw new MalformedSetupError("Unsafe identifier.");
  return setupsCollection(uid).doc(setupId).collection("revisions");
}

/** A revision number is a document id here, so it has to be one. */
function revisionDocId(revision: number): string {
  if (!Number.isSafeInteger(revision) || revision < 1) {
    throw new MalformedSetupError("invalid or missing field: revision");
  }
  return String(revision);
}

/**
 * Freezes a setup's current definition, inside the caller's transaction.
 *
 * Written by the thing that creates the association rather than by the setup editor,
 * and only for a revision somebody actually traded. The caller first reads this exact
 * revision path. If absent it is created; if present it is validated and left untouched,
 * including capturedAt. This function therefore only handles the absent case.
 *
 * The caller must have read `setup` within this same transaction, or the revision frozen
 * here may not be the revision the trade records.
 */
export function freezeSetupRevision(
  transaction: FirebaseFirestore.Transaction,
  uid: string,
  setup: Setup,
  capturedAt: string,
): SetupRevision {
  const frozen = freezeSetup(setup, capturedAt);
  const ref = revisionsCollection(uid, setup.id).doc(revisionDocId(setup.revision));

  transaction.create(ref, {
    setupId: frozen.setupId,
    revision: frozen.revision,
    name: frozen.name,
    market: frozen.market,
    direction: frozen.direction,
    description: frozen.description,
    rules: ruleFields(frozen.rules),
    capturedAt: frozen.capturedAt,
  });

  return frozen;
}

/** Reads a setup as it stood, inside a transaction, so an association cannot race an edit. */
export async function getSetupInTransaction(
  transaction: FirebaseFirestore.Transaction,
  uid: string,
  setupId: string,
): Promise<Setup | null> {
  if (!isSafeId(setupId)) return null;
  const doc = await transaction.get(setupsCollection(uid).doc(setupId));
  if (!doc.exists) return null;
  return toSetup(doc.id, doc.data() ?? {});
}

/**
 * Shared conflict fence with permanent deletion.
 *
 * A transaction query that currently returns no Trades is useful evidence, but a new
 * association must also contend on the setup document itself. That makes the two legal
 * outcomes explicit: either association commits and deletion retries into its usage
 * refusal, or deletion commits and association retries against a missing setup.
 */
export function touchSetupForTrade(
  transaction: FirebaseFirestore.Transaction,
  uid: string,
  setupId: string,
): void {
  transaction.update(setupsCollection(uid).doc(setupId), {
    tradeMutationToken: randomUUID(),
  });
}

/** Reads and validates one frozen definition within the caller's transaction. */
export async function getSetupRevisionInTransaction(
  transaction: FirebaseFirestore.Transaction,
  uid: string,
  setupId: string,
  revision: number,
): Promise<SetupRevision | null> {
  if (!isSafeId(setupId)) return null;
  if (!Number.isSafeInteger(revision) || revision < 1) return null;

  const doc = await transaction.get(
    revisionsCollection(uid, setupId).doc(revisionDocId(revision)),
  );
  if (!doc.exists) return null;
  return toSetupRevision(setupId, revision, doc.data() ?? {});
}

/**
 * The definition a trade was filed against.
 *
 * Null where no trade ever froze it — a setup that has only ever been edited has no
 * revision documents at all, which is the point of freezing lazily.
 */
export async function getSetupRevision(
  uid: string,
  setupId: string,
  revision: number,
): Promise<SetupRevision | null> {
  if (!isSafeId(setupId)) return null;
  if (!Number.isSafeInteger(revision) || revision < 1) return null;

  const doc = await revisionsCollection(uid, setupId).doc(String(revision)).get();
  if (!doc.exists) return null;

  return toSetupRevision(setupId, revision, doc.data() ?? {});
}

/** Removes lazy snapshots after the unreferenced parent setup has been deleted. */
export async function purgeSetupRevisions(uid: string, setupId: string): Promise<void> {
  if (!isSafeId(setupId)) throw new MalformedSetupError("Unsafe identifier.");
  const parent = await setupsCollection(uid).doc(setupId).get();
  if (parent.exists) {
    throw new SetupInUseError("Delete the unreferenced setup before purging its revisions.");
  }
  await getAdminDb().recursiveDelete(revisionsCollection(uid, setupId));
}

/** Read back exactly as strictly as a setup is; a frozen record is still a stored one. */
function toSetupRevision(
  setupId: string,
  revision: number,
  data: FirebaseFirestore.DocumentData,
): SetupRevision {
  if (data.setupId !== setupId) bad("setupId");
  if (typeof data.name !== "string" || data.name.trim() === "") bad("name");
  if (!isMarket(data.market)) bad("market");
  if (!isSetupDirection(data.direction)) bad("direction");
  if (data.revision !== revision) {
    bad("revision");
  }
  if (data.description !== null && typeof data.description !== "string") bad("description");
  if (!isExactInstant(data.capturedAt)) bad("capturedAt");
  if (typeof data.rules !== "object" || data.rules === null) bad("rules");
  for (const section of RULE_SECTIONS) {
    if (!Array.isArray((data.rules as Record<string, unknown>)[section])) {
      bad(`rules.${section}`);
    }
  }

  return {
    setupId,
    revision,
    name: data.name,
    market: data.market,
    direction: data.direction,
    description: data.description,
    rules: toRules(data.rules),
    capturedAt: data.capturedAt,
  };
}

/** Refuses an existing snapshot whose definition disagrees with its parent revision. */
export function assertSetupRevisionMatches(
  setup: Setup,
  snapshot: SetupRevision,
): void {
  const expected = freezeSetup(setup, snapshot.capturedAt);
  if (!sameSetupDefinition(snapshot, expected)) {
    throw new MalformedSetupError("Frozen setup revision does not match its setup revision.");
  }
}
