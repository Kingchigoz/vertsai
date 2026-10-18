import type { ReadDocument, ReadFirestore } from "../privacy/export.ts";
import { validateDeletionUid } from "./uid.ts";

/** Reads include listDocuments, which also finds subcollections of missing parent documents. */
export interface DeletionFirestore {
  db: ReadFirestore;
  /** Recheck ownership atomically for shared worker slots before deleting. */
  deleteDocument(path: string, ownerUid?: string): Promise<boolean>;
  recursiveDelete(path: string): Promise<void>;
}

export interface DeletionStorage {
  getFiles(options: { prefix: string }): Promise<[{ name: string; delete(options: { ignoreNotFound: true }): Promise<unknown> }[], ...unknown[]]>;
}

export interface DeletionAuth {
  getUser(uid: string): Promise<unknown>;
  deleteUser(uid: string): Promise<void>;
}

export async function deleteTopLevelUserData(store: DeletionFirestore, uid: string, { dryRun }: { dryRun: boolean }): Promise<Record<string, number>> {
  validateDeletionUid(uid);
  const counts: Record<string, number> = { coachTrialReplies: 0, _importWorkerQueue: 0, _importSourceCleanup: 0, _importWorkerQuarantine: 0, _importWorkerSlots: 0 };
  const remove = async (ref: ReadDocument, collection: string, ownerUid?: string) => {
    if (!(await ref.get()).exists) return;
    if (!dryRun && !await store.deleteDocument(ref.path, ownerUid)) return;
    counts[collection] += 1;
  };
  // Keep email-keyed trialLedger and coachTrialReplies: the one-trial-per-person policy
  // survives account deletion (lib/billing/access.ts, lib/coach-cap.ts and the privacy page).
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
