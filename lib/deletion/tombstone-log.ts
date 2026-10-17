import "server-only";

import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";

import { getAdminApp } from "@/lib/auth/admin";
import { HOLD_COPY_COLLECTION, TOMBSTONE_COLLECTION, deletionLogDatabaseId, liftedHoldCopyExpireAt, tombstoneId, type HoldCopy, type Tombstone, type TombstoneLog } from "@/lib/support/deletion-log";
import { isHoldReason } from "@/lib/support/model";

/**
 * CR-010: tombstones in the separate deletion-log Firestore database (DELETION_LOG_DATABASE_ID,
 * default "deletion-log"), never in the main database, so restoring the main database cannot
 * restore away the record that something was deleted. Exactly { kind, uid | id, deletedAt, expireAt }.
 */
export function firestoreTombstoneLog(db: Firestore = getFirestore(getAdminApp(), deletionLogDatabaseId())): TombstoneLog {
  const col = db.collection(TOMBSTONE_COLLECTION);
  const holds = db.collection(HOLD_COPY_COLLECTION);
  const toCopy = (v: FirebaseFirestore.DocumentData | undefined): HoldCopy | null =>
    v && v.kind === "supportIssue" && isHoldReason(v.holdReason) && v.holdStartedAt instanceof Timestamp
      ? { kind: "supportIssue", holdReason: v.holdReason, holdStartedAt: v.holdStartedAt.toDate(), liftedAt: v.liftedAt instanceof Timestamp ? v.liftedAt.toDate() : null }
      : null;
  return {
    /*
     * Hold copies: exactly { kind, holdReason, holdStartedAt, liftedAt }. An active copy has no
     * expireAt (set() replaces the whole document, so a re-applied hold drops an old one); a lifted
     * copy also has expireAt = liftedAt + 42 days (liftedHoldCopyExpireAt). Reads never return it.
     */
    async getHold(recordId: string) {
      return toCopy((await holds.doc(recordId).get()).data());
    },
    async putHold(recordId: string, copy: HoldCopy) {
      await holds.doc(recordId).set({
        kind: copy.kind,
        holdReason: copy.holdReason,
        holdStartedAt: Timestamp.fromDate(copy.holdStartedAt),
        liftedAt: copy.liftedAt ? Timestamp.fromDate(copy.liftedAt) : null,
        ...(copy.liftedAt ? { expireAt: Timestamp.fromDate(liftedHoldCopyExpireAt(copy.liftedAt)) } : {}),
      });
    },
    async deleteHold(recordId: string) {
      await holds.doc(recordId).delete();
    },
    async liftHold(recordId: string, liftedAt: Date) {
      await db.runTransaction(async (tx) => {
        const ref = holds.doc(recordId);
        const copy = toCopy((await tx.get(ref)).data());
        if (copy && copy.liftedAt === null) tx.update(ref, { liftedAt: Timestamp.fromDate(liftedAt), expireAt: Timestamp.fromDate(liftedHoldCopyExpireAt(liftedAt)) });
      });
    },
    async listHolds() {
      const out = new Map<string, HoldCopy>();
      for (const d of (await holds.get()).docs) {
        const copy = toCopy(d.data());
        if (copy) out.set(d.id, copy);
      }
      return out;
    },
    async write(t: Tombstone) {
      const base = { kind: t.kind, deletedAt: Timestamp.fromDate(t.deletedAt), expireAt: Timestamp.fromDate(t.expireAt) };
      await col.doc(tombstoneId(t)).set(t.kind === "account" ? { ...base, uid: t.uid } : { ...base, id: t.id });
    },
    async list() {
      const snap = await col.get();
      const out: Tombstone[] = [];
      for (const d of snap.docs) {
        const v = d.data();
        const deletedAt = (v.deletedAt as Timestamp).toDate();
        const expireAt = (v.expireAt as Timestamp).toDate();
        if (v.kind === "account" && typeof v.uid === "string") out.push({ kind: "account", uid: v.uid, deletedAt, expireAt });
        else if (v.kind === "supportIssue" && typeof v.id === "string") out.push({ kind: "supportIssue", id: v.id, deletedAt, expireAt });
      }
      return out;
    },
    async hasAccount(uid: string) {
      return (await col.doc(tombstoneId({ kind: "account", uid, deletedAt: new Date(0), expireAt: new Date(0) })).get()).exists;
    },
  };
}
