/**
 * SUP-001: removing a trader's Sophia records when their account is deleted (the account-deletion
 * step, lib/deletion/account). Deletes immediately, whatever a record's expireAt says.
 *
 * ─── Held records (Victoria's ruling via Atlas, 2026-10-17: a legal hold wins) ───────────────
 * For each issue under a legal or dispute hold, ONLY these are kept: the issue record, its
 * messages, its audit trail and the items the trader shared on it. Each kept record is marked
 * accountDeleted / accountDeletedAt. Everything else of the trader's (other issues, every chat,
 * internal notes, including those on the held issue, and the usage counter) is deleted. No
 * tombstone is written for a kept record until its hold is lifted (lib/support/service
 * liftIssueHold), which deletes it with its children and writes a supportIssue tombstone.
 */
import { SUPPORT_COLLECTIONS as C, SUPPORT_COLLECTION_NAMES, type SupportCollection } from "./model.ts";
import type { SupportContext, SupportDoc } from "./store.ts";

/** Child collections kept with a held issue. Internal notes are deliberately not in this list. */
export const HELD_ISSUE_KEPT_CHILDREN: readonly SupportCollection[] = [C.messages, C.audit, C.sharedItems];

export interface SupportDeletionCounts {
  deleted: number;
  retainedHeldIssues: number;
  retainedRecords: number;
}

/** Firestore commits at most 500 writes; stay well under. */
const CHUNK = 400;

export async function deleteSupportUserData(ctx: SupportContext, uid: string, { dryRun = false }: { dryRun?: boolean } = {}): Promise<SupportDeletionCounts> {
  if (typeof uid !== "string" || !uid) throw new TypeError("uid is required");
  const now = ctx.now();
  const docs = new Map<SupportCollection, SupportDoc[]>();
  await ctx.store.run(async (tx) => {
    for (const collection of SUPPORT_COLLECTION_NAMES) docs.set(collection, await tx.where(collection, "uid", uid));
  });

  /* ── the held branch ─────────────────────────────────────────────────────────── */
  const held = new Set((docs.get(C.issues) ?? []).filter((i) => typeof i.holdReason === "string" && i.holdReason).map((i) => i.id));
  const keep = (collection: SupportCollection, doc: SupportDoc): boolean => {
    if (collection === C.issues) return held.has(doc.id);
    return HELD_ISSUE_KEPT_CHILDREN.includes(collection) && typeof doc.issueId === "string" && held.has(doc.issueId);
  };
  /* ──────────────────────────────────────────────────────────────────────────────── */

  const ops: { collection: SupportCollection; doc: SupportDoc; kind: "delete" | "mark" }[] = [];
  for (const [collection, list] of docs) {
    for (const doc of list) ops.push({ collection, doc, kind: keep(collection, doc) ? "mark" : "delete" });
  }
  const counts: SupportDeletionCounts = {
    deleted: ops.filter((o) => o.kind === "delete").length,
    retainedHeldIssues: held.size,
    retainedRecords: ops.filter((o) => o.kind === "mark").length,
  };
  if (dryRun) return counts;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const chunk = ops.slice(i, i + CHUNK);
    await ctx.store.run(async (tx) => {
      for (const op of chunk) {
        if (op.kind === "delete") tx.delete(op.collection, op.doc.id);
        else if (op.doc.accountDeleted !== true) tx.set(op.collection, { ...op.doc, accountDeleted: true, accountDeletedAt: now });
      }
    });
  }
  return counts;
}
