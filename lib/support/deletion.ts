/**
 * SUP-001: removing a trader's Sophia records when their account is deleted (the account-deletion
 * step, lib/deletion/account). Deletes immediately, whatever a record's expireAt says.
 *
 * ─── Held records (Victoria's ruling via Atlas, 2026-10-17: a legal hold wins) ───────────────
 * For each issue under a legal or dispute hold, ONLY these are kept: the issue record, its
 * messages, its audit trail, the items the trader shared on it, and the internal notes on that
 * issue itself (Victoria's ruling on open question 7: notes may be dispute evidence; they stay
 * admin-only, firestore.rules). Each kept record is marked accountDeleted / accountDeletedAt.
 * Everything else of the trader's (other issues and their notes, every chat, and the usage
 * counter) is deleted. No tombstone is written for a kept record until its hold is lifted
 * (lib/support/service liftIssueHold), which deletes it with all its children, kept notes
 * included, and writes a supportIssue tombstone.
 *
 * ─── Which issues count as held: hold copies first (Atlas/Nora, restore precedence) ─────────
 * When the hold copies from the deletion-log database are passed in (`holds`), they decide:
 *   - an ACTIVE copy (liftedAt null): held, whatever the record says. The kept record gets the
 *     hold fields back from the copy, and no expireAt (on it or its kept children).
 *   - a LIFTED copy: not held, whatever the record says. A record that still shows the hold
 *     (a restore taken before the lift) is deleted and a supportIssue tombstone is written.
 *   - no copy: the record's own hold fields count.
 * The live account deletion and the after-restore re-delete both call this same function.
 * (A supportIssue tombstone wins over all of this; lib/deletion/redelete applies those first.)
 */
import { holdCopyActive, issueTombstone, type HoldCopy, type TombstoneLog } from "./deletion-log.ts";
import { setExpireAt } from "./lifecycle.ts";
import { SUPPORT_COLLECTIONS as C, SUPPORT_COLLECTION_NAMES, type SupportCollection } from "./model.ts";
import type { SupportContext, SupportDoc } from "./store.ts";

/** Child collections kept with a held issue: only records carrying that issue's own id. */
export const HELD_ISSUE_KEPT_CHILDREN: readonly SupportCollection[] = [C.messages, C.audit, C.sharedItems, C.notes];

export interface SupportDeletionCounts {
  deleted: number;
  retainedHeldIssues: number;
  retainedRecords: number;
  /** Kept issues whose hold fields were put back from an active hold copy. */
  holdsReappliedFromCopy: number;
  /** Issues that showed a hold but whose copy was lifted: deleted, with a supportIssue tombstone. */
  liftedHoldsDeleted: number;
}

export interface SupportDeletionOptions {
  dryRun?: boolean;
  /** Hold copies from the deletion-log database (TombstoneLog.listHolds). */
  holds?: ReadonlyMap<string, HoldCopy>;
  /** Where the tombstone for a lifted-copy issue is written. Required whenever `holds` is. */
  log?: TombstoneLog;
}

/** Firestore commits at most 500 writes; stay well under. */
const CHUNK = 400;

const recordShowsHold = (doc: SupportDoc) => typeof doc.holdReason === "string" && doc.holdReason.length > 0;
const same = (a: SupportDoc, b: SupportDoc) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

export async function deleteSupportUserData(ctx: SupportContext, uid: string, { dryRun = false, holds, log }: SupportDeletionOptions = {}): Promise<SupportDeletionCounts> {
  if (typeof uid !== "string" || !uid) throw new TypeError("uid is required");
  if (holds && !log) throw new TypeError("a log is required with hold copies");
  const now = ctx.now();
  const docs = new Map<SupportCollection, SupportDoc[]>();
  await ctx.store.run(async (tx) => {
    for (const collection of SUPPORT_COLLECTION_NAMES) docs.set(collection, await tx.where(collection, "uid", uid));
  });

  /* ── the held branch ─────────────────────────────────────────────────────────── */
  const issues = docs.get(C.issues) ?? [];
  const activeCopy = new Map<string, HoldCopy>();
  const liftedButShown = new Set<string>();
  const held = new Set<string>();
  for (const issue of issues) {
    const copy = holds?.get(issue.id);
    if (copy && holdCopyActive(copy)) {
      held.add(issue.id);
      activeCopy.set(issue.id, copy);
    } else if (copy) {
      if (recordShowsHold(issue)) liftedButShown.add(issue.id);
    } else if (recordShowsHold(issue)) {
      held.add(issue.id);
    }
  }
  const keep = (collection: SupportCollection, doc: SupportDoc): boolean => {
    if (collection === C.issues) return held.has(doc.id);
    return HELD_ISSUE_KEPT_CHILDREN.includes(collection) && typeof doc.issueId === "string" && held.has(doc.issueId);
  };
  /** A kept record, cut down: marked accountDeleted; a re-held issue gets its hold back from the copy. */
  const keptVersion = (collection: SupportCollection, doc: SupportDoc): SupportDoc => {
    let next: SupportDoc = { ...doc, accountDeleted: true, accountDeletedAt: doc.accountDeletedAt instanceof Date ? doc.accountDeletedAt : now };
    const issueId = collection === C.issues ? doc.id : (doc.issueId as string);
    const copy = activeCopy.get(issueId);
    if (copy && collection === C.issues) {
      next = {
        ...next,
        holdReason: copy.holdReason,
        holdStartedAt: copy.holdStartedAt,
        holdPlacedBy: typeof doc.holdPlacedBy === "string" ? doc.holdPlacedBy : "system",
        holdReviewedAt: doc.holdReviewedAt instanceof Date ? doc.holdReviewedAt : copy.holdStartedAt,
      };
    }
    return setExpireAt(next, null);
  };
  /* ──────────────────────────────────────────────────────────────────────────────── */

  const ops: { collection: SupportCollection; doc: SupportDoc; kind: "delete" | "mark" | "unchanged" }[] = [];
  for (const [collection, list] of docs) {
    for (const doc of list) {
      if (!keep(collection, doc)) ops.push({ collection, doc, kind: "delete" });
      else {
        const next = keptVersion(collection, doc);
        ops.push({ collection, doc: next, kind: same(next, doc) ? "unchanged" : "mark" });
      }
    }
  }
  const reheld = issues.filter((i) => {
    const copy = activeCopy.get(i.id);
    return copy && (i.holdReason !== copy.holdReason || !(i.holdStartedAt instanceof Date) || i.holdStartedAt.getTime() !== copy.holdStartedAt.getTime());
  });
  for (const issue of reheld) {
    const copy = activeCopy.get(issue.id)!;
    ops.push({
      collection: C.audit,
      kind: "mark",
      doc: {
        id: ctx.newId(), uid, issueId: issue.id, actor: "system", action: "re-apply hold", from: typeof issue.holdReason === "string" ? issue.holdReason : null,
        to: copy.holdReason, detail: "restore: hold copy is active", at: now, accountDeleted: true, accountDeletedAt: issue.accountDeletedAt instanceof Date ? issue.accountDeletedAt : now,
      },
    });
  }
  const counts: SupportDeletionCounts = {
    deleted: ops.filter((o) => o.kind === "delete").length,
    retainedHeldIssues: held.size,
    retainedRecords: [...docs].reduce((n, [collection, list]) => n + list.filter((d) => keep(collection, d)).length, 0),
    holdsReappliedFromCopy: reheld.length,
    liftedHoldsDeleted: liftedButShown.size,
  };
  if (dryRun) return counts;
  /* A record still showing a lifted hold: its own tombstone first, as when the hold was lifted. */
  for (const id of liftedButShown) await log!.write(issueTombstone(id, now));
  const writes = ops.filter((o) => o.kind !== "unchanged");
  for (let i = 0; i < writes.length; i += CHUNK) {
    const chunk = writes.slice(i, i + CHUNK);
    await ctx.store.run(async (tx) => {
      for (const op of chunk) {
        if (op.kind === "delete") tx.delete(op.collection, op.doc.id);
        else tx.set(op.collection, op.doc);
      }
    });
  }
  return counts;
}
