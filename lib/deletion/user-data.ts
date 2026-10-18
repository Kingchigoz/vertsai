import { createHash } from "node:crypto";
import { normaliseTrialEmail } from "../billing/entitlement.ts";
import { COACH_CAP_MARKER, readCount } from "../coach-cap.ts";
import type { ReadDocument, ReadFirestore } from "../privacy/export.ts";
import { validateDeletionUid } from "./uid.ts";

/** Reads include listDocuments, which also finds subcollections of missing parent documents. */
export interface DeletionFirestore {
  db: ReadFirestore;
  /** Recheck ownership atomically for shared worker slots before deleting. */
  deleteDocument(path: string, ownerUid?: string): Promise<boolean>;
  /** Transform the current document in a transaction: null deletes, undefined leaves it unchanged. Never merges. */
  replaceDocument(path: string, replacement: (data: Record<string, unknown>) => Record<string, unknown> | null | undefined): Promise<boolean>;
  recursiveDelete(path: string): Promise<void>;
}

export interface DeletionStorage {
  getFiles(options: { prefix: string }): Promise<[{ name: string; delete(options: { ignoreNotFound: true }): Promise<unknown> }[], ...unknown[]]>;
}

export interface DeletionAuth {
  getUser(uid: string): Promise<{ email?: string }>;
  deleteUser(uid: string): Promise<void>;
}

export function deletionTrialLedgerKey(email: string): string {
  return createHash("sha256").update(normaliseTrialEmail(email)).digest("hex");
}

async function accountEmail(store: DeletionFirestore, auth: DeletionAuth, uid: string): Promise<string | undefined> {
  let email: unknown;
  try {
    email = (await auth.getUser(uid)).email;
  } catch (error) {
    if (!(typeof error === "object" && error !== null && "code" in error && error.code === "auth/user-not-found")) throw error;
    email = (await store.db.doc(`users/${uid}`).get()).data()?.email;
  }
  return typeof email === "string" && email.trim() ? email : undefined;
}

export async function deleteTopLevelUserData(store: DeletionFirestore, auth: DeletionAuth, uid: string, { dryRun }: { dryRun: boolean }): Promise<Record<string, number>> {
  validateDeletionUid(uid);
  const counts: Record<string, number> = { trialLedgerStripped: 0, coachTrialRepliesStripped: 0, trialLedgerUnresolved: 0, coachTrialReplies: 0, _importWorkerQueue: 0, _importSourceCleanup: 0, _importWorkerQuarantine: 0, _importWorkerSlots: 0 };
  const remove = async (ref: ReadDocument, collection: string, ownerUid?: string) => {
    if (!(await ref.get()).exists) return;
    if (!dryRun && !await store.deleteDocument(ref.path, ownerUid)) return;
    counts[collection] += 1;
  };
  // Retain only trial enforcement state under the email hash: the start, reply count,
  // and existing cap marker. Losing the marker would make a recreated capped trial uncapped.
  const email = await accountEmail(store, auth, uid);
  if (email === undefined) counts.trialLedgerUnresolved = 1;
  else {
    const key = deletionTrialLedgerKey(email);
    for (const [collection, field, count] of [
      ["trialLedger", "trialStartedAtMs", "trialLedgerStripped"],
      ["coachTrialReplies", "replies", "coachTrialRepliesStripped"],
    ] as const) {
      const ref = store.db.doc(`${collection}/${key}`);
      const replacement = (data: Record<string, unknown>) => {
        const value = data[field];
        const valid = typeof value === "number" && Number.isFinite(value);
        if (!valid) return null;
        const kept: Record<string, unknown> = { [field]: field === "replies" ? readCount(value) : value };
        if (collection === "trialLedger" && data.coachCap === COACH_CAP_MARKER) kept.coachCap = COACH_CAP_MARKER;
        if (Object.keys(data).length === Object.keys(kept).length
          && Object.keys(data).every((key) => Object.hasOwn(kept, key) && data[key] === kept[key])) return undefined;
        return kept;
      };
      if (dryRun) {
        const doc = await ref.get();
        if (doc.exists && replacement(doc.data() ?? {}) !== undefined) counts[count] += 1;
      } else if (await store.replaceDocument(ref.path, replacement)) counts[count] += 1;
    }
  }
  await remove(store.db.doc(`coachTrialReplies/uid-${uid}`), "coachTrialReplies");
  for (const collection of [store.db.collection("_importWorkerQueue"), store.db.collection("_importSourceCleanup"), store.db.collection("_importWorkerSlots")]) {
    const { docs } = await collection.where("ownerUid", "==", uid).get();
    for (const doc of docs) {
      if (doc.data()?.ownerUid !== uid) throw new Error("Deletion ownership mismatch");
      if (collection.id === "_importWorkerQueue" || collection.id === "_importSourceCleanup") {
        // import-worker-control and server/import-worker key quarantine by queue/cleanup
        // id. Remove it FIRST so a failed deletion retains ownerUid for the retry.
        await remove(store.db.doc(`_importWorkerQuarantine/${doc.id}`), "_importWorkerQuarantine");
      }
      await remove(doc.ref, collection.id, uid);
    }
  }
  // importLearningCohorts/Transitions are shared aggregates; importLearning handles markers.
  return counts;
}

export async function deleteUserStorage(bucket: DeletionStorage, uid: string, { dryRun }: { dryRun: boolean }): Promise<Record<string, number>> {
  validateDeletionUid(uid);
  // All user files (screenshots/setup examples, originals/previews) use users/{uid}/.
  // Import uploads are Firestore source shards, not a separate Storage prefix
  // (lib/firestore/{screenshots,setup-examples,import-sessions}.ts).
  const prefix = `users/${uid}/`;
  const [files] = await bucket.getFiles({ prefix });
  if (files.some((file) => !file.name.startsWith(prefix))) throw new Error("Storage deletion prefix mismatch");
  for (const file of files) if (!dryRun) await file.delete({ ignoreNotFound: true });
  return { files: files.length };
}

async function countTree(ref: ReadDocument): Promise<number> {
  let count = (await ref.get()).exists ? 1 : 0;
  for (const collection of await ref.listCollections()) {
    for (const child of await collection.listDocuments()) count += await countTree(child);
  }
  return count;
}

export async function deleteUserFirestore(store: DeletionFirestore, uid: string, { dryRun }: { dryRun: boolean }): Promise<Record<string, number>> {
  validateDeletionUid(uid);
  const path = `users/${uid}`;
  const documents = await countTree(store.db.doc(path));
  if (!dryRun && documents) await store.recursiveDelete(path);
  return { documents };
}

export async function deleteUserAuth(auth: DeletionAuth, uid: string, { dryRun }: { dryRun: boolean }): Promise<Record<string, number>> {
  validateDeletionUid(uid);
  try {
    if (dryRun) await auth.getUser(uid);
    else await auth.deleteUser(uid);
    return { users: 1 };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "auth/user-not-found") return { users: 0 };
    throw error;
  }
}
