/**
 * One shared list for live deletion and after-restore re-deletion, after the tombstone:
 * stripe first (unions billing/current.customerId with all metadata.uid search matches);
 * importLearning next (needs the private seed); support (keeps cut-down held records);
 * topLevel (strip email-keyed trial records; remove uid-owned counters/worker records);
 * storage (all users/{uid}/ files); firestore (the entire user tree, including missing
 * parents); auth LAST (retain account identity until all earlier work completes).
 * Each step is idempotent; failures stop later steps, and dry runs only read/count.
 */
import "server-only";

import { deleteImportLearningUserData } from "@/lib/firestore/import-learning";
import { deleteSupportUserData } from "@/lib/support/deletion";
import type { TombstoneLog } from "@/lib/support/deletion-log";
import { supportContext } from "@/lib/support/firestore-store";

import { deleteAccountData, type AccountDeletionStep } from "@/lib/deletion/account";
import { firestoreTombstoneLog } from "@/lib/deletion/tombstone-log";
import { buildAccountDeletionSteps } from "@/lib/deletion/steps";
import { getAdminDb } from "@/lib/firestore/admin";
import { getAdminBucket } from "@/lib/firestore/storage";
import { getAdminAuth } from "@/lib/auth/admin";
import { getStripe } from "@/lib/billing/stripe";

/**
 * The account-deletion steps, in order (docs/runbooks/account-deletion-request.md). Manual admin
 * operation, like deleteImportLearningUserData: no app action or lifecycle hook calls it.
 * The after-restore re-delete script runs this same list.
 */
export function accountDeletionSteps(log: TombstoneLog = firestoreTombstoneLog()): AccountDeletionStep[] {
  const support = supportContext();
  const db = getAdminDb();
  return buildAccountDeletionSteps({
    firestore: {
      db,
      deleteDocument: (path, ownerUid) => db.runTransaction(async (tx) => {
        const ref = db.doc(path);
        const doc = await tx.get(ref);
        if (!doc.exists || (ownerUid !== undefined && doc.data()?.ownerUid !== ownerUid)) return false;
        tx.delete(ref);
        return true;
      }),
      replaceDocument: (path, replacement) => db.runTransaction(async (tx) => {
        const ref = db.doc(path);
        const doc = await tx.get(ref);
        if (!doc.exists) return false;
        const data = replacement(doc.data() ?? {});
        if (data === undefined) return false;
        if (data === null) tx.delete(ref);
        else tx.set(ref, data);
        return true;
      }),
      recursiveDelete: (path) => db.recursiveDelete(db.doc(path)),
    },
    storage: getAdminBucket(),
    auth: getAdminAuth(),
    stripe: getStripe(),
    importLearning: (uid, { dryRun }) => deleteImportLearningUserData(uid, { dryRun }),
    /* Hold copies decide which issues are held (restore precedence; lib/support/deletion). */
    support: async (uid, { dryRun }) => ({ ...(await deleteSupportUserData(support, uid, { dryRun, holds: await log.listHolds(), log })) }),
  });
}

export function deleteAccount(uid: string, options: { dryRun?: boolean } = {}) {
  const log = firestoreTombstoneLog();
  return deleteAccountData({ log, steps: accountDeletionSteps(log), now: () => new Date() }, uid, options);
}
