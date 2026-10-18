import "server-only";

import { FieldPath, Timestamp, type DocumentData, type Firestore } from "firebase-admin/firestore";

import { getAdminDb } from "@/lib/firestore/admin";

import { decodeIssueCursor, encodeIssueCursor, SUPPORT_QUEUE_PAGE_SIZE } from "./queue-page.ts";
import type { SupportCollection } from "./model.ts";
import type { SupportContext, SupportDoc, SupportStore, SupportTx } from "./store.ts";

/**
 * SUP-001: Sophia's records in Firestore, through the Admin SDK (server only; firestore.rules keep
 * clients out). Dates are written as Firestore Timestamps, which is what a TTL policy on
 * `expireAt` needs, and read back as Dates. A field that is absent in the record is absent in the
 * document: every write is a full set, so clearing expireAt removes the field.
 */
function toDates(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toDate();
  if (Array.isArray(value)) return value.map(toDates);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toDates(v)]));
  }
  return value;
}

function clean(doc: SupportDoc): DocumentData {
  const { id: _id, ...rest } = doc;
  void _id;
  return stripUndefined(rest);
}

function stripUndefined(value: Record<string, unknown>): DocumentData {
  const out: DocumentData = {};
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    out[k] = v && typeof v === "object" && !(v instanceof Date) && !Array.isArray(v) ? stripUndefined(v as Record<string, unknown>) : v;
  }
  return out;
}

const read = (id: string, data: DocumentData | undefined): SupportDoc => ({ ...(toDates(data ?? {}) as Record<string, unknown>), id });

export function firestoreSupportStore(db: Firestore = getAdminDb()): SupportStore {
  return {
    run: (work) =>
      db.runTransaction(async (transaction) => {
        const tx: SupportTx = {
          async get(collection: SupportCollection, id: string) {
            const snap = await transaction.get(db.collection(collection).doc(id));
            return snap.exists ? read(snap.id, snap.data()) : null;
          },
          async where(collection: SupportCollection, field: string, value: string) {
            const snap = await transaction.get(db.collection(collection).where(field, "==", value));
            return snap.docs.map((d) => read(d.id, d.data()));
          },
          set(collection: SupportCollection, doc: SupportDoc) {
            transaction.set(db.collection(collection).doc(doc.id), clean(doc));
          },
          delete(collection: SupportCollection, id: string) {
            transaction.delete(db.collection(collection).doc(id));
          },
        };
        return work(tx);
      }),
    async countExpired(collection, now) {
      const snap = await db.collection(collection).where("expireAt", "<", Timestamp.fromDate(now)).count().get();
      return snap.data().count;
    },
    async issuePage(cursor) {
      // Matching descending directions use the existing createdAt single-field index.
      const ordered = db.collection("supportIssues").orderBy("createdAt", "desc").orderBy(FieldPath.documentId(), "desc");
      const after = decodeIssueCursor(cursor);
      const query = after ? ordered.startAfter(Timestamp.fromDate(after.createdAt), after.id) : ordered;
      const snap = await query.limit(SUPPORT_QUEUE_PAGE_SIZE).get();
      const issues = snap.docs.map((d) => read(d.id, d.data()));
      const last = issues.at(-1);
      // One bounded lookahead distinguishes a full final page from a page with a successor.
      const more = last && issues.length === SUPPORT_QUEUE_PAGE_SIZE
        ? !(await ordered.startAfter(Timestamp.fromDate(last.createdAt as Date), last.id).limit(1).get()).empty
        : false;
      return { issues, nextCursor: more && last ? encodeIssueCursor(last.createdAt as Date, last.id) : null };
    },
  };
}

export function supportContext(store: SupportStore = firestoreSupportStore()): SupportContext {
  return { store, now: () => new Date(), newId: () => crypto.randomUUID() };
}
