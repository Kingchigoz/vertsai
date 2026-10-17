/**
 * CR-010: after a backup is restored, delete again everything that had been deleted.
 *
 * 1. supportIssue tombstones first: that issue and every record carrying its id are deleted even if
 *    the restored copy still shows a hold (the restore can predate the hold being lifted).
 * 2. account tombstones: the same account-deletion steps as the live path (lib/deletion/account),
 *    without writing a new tombstone. Held Sophia records in the restored data are kept by that
 *    step (lib/support/deletion) and reported as a count.
 * 3. Records with a past expireAt are only counted: TTL removes them again without a tombstone.
 * Idempotent; a dry run writes nothing. The summary holds counts only, never an id or personal data.
 */
import type { TombstoneLog } from "../support/deletion-log.ts";
import { SUPPORT_COLLECTION_NAMES } from "../support/model.ts";
import { deleteIssueAndChildren } from "../support/service.ts";
import type { SupportContext } from "../support/store.ts";
import { deleteAccountData, type AccountDeletionStep } from "./account.ts";

export interface RedeleteSummary {
  dryRun: boolean;
  accountTombstones: number;
  issueTombstones: number;
  issueRecordsDeleted: number;
  accountSteps: Record<string, Record<string, number>>;
  expiredAwaitingTtl: Record<string, number>;
}

export async function redeleteAfterRestore(
  deps: { log: TombstoneLog; support: SupportContext; steps: readonly AccountDeletionStep[] },
  { dryRun }: { dryRun: boolean },
): Promise<RedeleteSummary> {
  const tombstones = await deps.log.list();
  const summary: RedeleteSummary = { dryRun, accountTombstones: 0, issueTombstones: 0, issueRecordsDeleted: 0, accountSteps: {}, expiredAwaitingTtl: {} };

  for (const t of tombstones) {
    if (t.kind !== "supportIssue") continue;
    summary.issueTombstones += 1;
    if (dryRun) {
      const found = await deps.support.store.run((tx) => tx.get("supportIssues", t.id));
      summary.issueRecordsDeleted += found ? 1 : 0;
    } else {
      summary.issueRecordsDeleted += await deleteIssueAndChildren(deps.support, t.id);
    }
  }

  const accountDeps = { log: deps.log, steps: deps.steps, now: deps.support.now };
  for (const t of tombstones) {
    if (t.kind !== "account") continue;
    summary.accountTombstones += 1;
    const counts = await deleteAccountData(accountDeps, t.uid, { dryRun, writeTombstone: false });
    for (const [step, values] of Object.entries(counts)) {
      const total = (summary.accountSteps[step] ??= {});
      for (const [key, n] of Object.entries(values)) total[key] = (total[key] ?? 0) + n;
    }
  }

  const now = deps.support.now();
  for (const collection of SUPPORT_COLLECTION_NAMES) summary.expiredAwaitingTtl[collection] = await deps.support.store.countExpired(collection, now);
  return summary;
}
