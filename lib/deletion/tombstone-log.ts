import "server-only";

import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";

import { getAdminApp } from "@/lib/auth/admin";
import { TOMBSTONE_COLLECTION, deletionLogDatabaseId, tombstoneId, type Tombstone, type TombstoneLog } from "@/lib/support/deletion-log";

/**
 * CR-010: tombstones in the separate deletion-log Firestore database (DELETION_LOG_DATABASE_ID,
 * default "deletion-log"), never in the main database, so restoring the main database cannot
 * restore away the record that something was deleted. Exactly { kind, uid | id, deletedAt, expireAt }.
 */
export function firestoreTombstoneLog(db: Firestore = getFirestore(getAdminApp(), deletionLogDatabaseId())): TombstoneLog {
  const col = db.collection(TOMBSTONE_COLLECTION);
  return {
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
