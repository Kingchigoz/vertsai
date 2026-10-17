import "server-only";

import { deleteImportLearningUserData } from "@/lib/firestore/import-learning";
import { deleteSupportUserData } from "@/lib/support/deletion";
import type { TombstoneLog } from "@/lib/support/deletion-log";
import { supportContext } from "@/lib/support/firestore-store";

import { deleteAccountData, type AccountDeletionStep } from "@/lib/deletion/account";
import { firestoreTombstoneLog } from "@/lib/deletion/tombstone-log";

/**
 * The account-deletion steps, in order (docs/runbooks/account-deletion-request.md). Manual admin
 * operation, like deleteImportLearningUserData: no app action or lifecycle hook calls it.
 * The after-restore re-delete script runs this same list.
 */
export function accountDeletionSteps(log: TombstoneLog = firestoreTombstoneLog()): AccountDeletionStep[] {
  const support = supportContext();
  return [
    { name: "importLearning", run: (uid, { dryRun }) => deleteImportLearningUserData(uid, { dryRun }) },
    /* Hold copies decide which issues are held (restore precedence; lib/support/deletion). */
    { name: "support", run: async (uid, { dryRun }) => ({ ...(await deleteSupportUserData(support, uid, { dryRun, holds: await log.listHolds(), log })) }) },
  ];
}

export function deleteAccount(uid: string, options: { dryRun?: boolean } = {}) {
  const log = firestoreTombstoneLog();
  return deleteAccountData({ log, steps: accountDeletionSteps(log), now: () => new Date() }, uid, options);
}
