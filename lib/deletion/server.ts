import "server-only";

import { deleteImportLearningUserData } from "@/lib/firestore/import-learning";
import { deleteSupportUserData } from "@/lib/support/deletion";
import { supportContext } from "@/lib/support/firestore-store";

import { deleteAccountData, type AccountDeletionStep } from "@/lib/deletion/account";
import { firestoreTombstoneLog } from "@/lib/deletion/tombstone-log";

/**
 * The account-deletion steps, in order (docs/runbooks/account-deletion-request.md). Manual admin
 * operation, like deleteImportLearningUserData: no app action or lifecycle hook calls it.
 * The after-restore re-delete script runs this same list.
 */
export function accountDeletionSteps(): AccountDeletionStep[] {
  const support = supportContext();
  return [
    { name: "importLearning", run: (uid, { dryRun }) => deleteImportLearningUserData(uid, { dryRun }) },
    { name: "support", run: async (uid, { dryRun }) => ({ ...(await deleteSupportUserData(support, uid, { dryRun })) }) },
  ];
}

export function deleteAccount(uid: string, options: { dryRun?: boolean } = {}) {
  return deleteAccountData({ log: firestoreTombstoneLog(), steps: accountDeletionSteps(), now: () => new Date() }, uid, options);
}
