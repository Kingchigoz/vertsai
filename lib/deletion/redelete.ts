/**
 * CR-010: after a backup is restored, delete again everything that had been deleted.
 *
 * 1. supportIssue tombstones first: that issue and every record carrying its id are deleted even if
 *    the restored copy still shows a hold (the restore can predate the hold being lifted).
 * 2. account tombstones: the same account-deletion steps as the live path (lib/deletion/account),
 *    without writing a new tombstone. Held Sophia records in the restored data are kept by that
 *    step (lib/support/deletion) and reported as a count.
 *    Hold copies (deletion-log `holds/`) decide which of those are held, through the same shared
 *    cut-down function as the live deletion (lib/support/deletion deleteSupportUserData):
 *    an active copy keeps the record cut down with its hold fields put back from the copy, even if
 *    the restore predates the hold being placed; a lifted copy deletes the record (and writes its
 *    tombstone) even if the restore predates the lift; with no copy, the record's own hold counts.
 * 3. Live accounts (no tombstone): the hold copy wins over the restored record. An active copy puts
 *    the hold back on; a lifted copy takes it off (lib/support/service restoreHoldFromCopy).
 * 4. Records with a past expireAt are only counted: TTL removes them again without a tombstone.
 *
 * Precedence, strongest first: the record's own tombstone; an active hold copy; a lifted hold
 * copy; the restored record's own hold fields.
 * Idempotent; a dry run writes nothing. The summary holds counts only, never an id or personal data.
 */
import type { TombstoneLog } from "../support/deletion-log.ts";
import { SUPPORT_COLLECTION_NAMES } from "../support/model.ts";
import { issueTombstone } from "../support/deletion-log.ts";
import { deleteIssueAndChildren, restoreHoldFromCopy } from "../support/service.ts";
import type { SupportContext } from "../support/store.ts";
import { deleteAccountData, type AccountDeletionStep } from "./account.ts";

export interface RedeleteSummary {
  dryRun: boolean;
  /** Hold copies in deletion-log `holds/`: must equal the count recorded at the pre-restore export. */
  holdCopies: number;
  accountTombstones: number;
  issueTombstones: number;
  issueRecordsDeleted: number;
  /** Live-account issues whose hold was put back (active copy) or taken off (lifted copy). */
  holdsReappliedFromCopy: number;
  holdsLiftedFromCopy: number;
  /** Issues kept for a deleted account whose copy was lifted, with no account tombstone left: deleted, with a tombstone. */
  liftedHoldsDeleted: number;
  accountSteps: Record<string, Record<string, number>>;
  expiredAwaitingTtl: Record<string, number>;
}

export async function redeleteAfterRestore(
  deps: { log: TombstoneLog; support: SupportContext; steps: readonly AccountDeletionStep[] },
  { dryRun }: { dryRun: boolean },
): Promise<RedeleteSummary> {
  const tombstones = await deps.log.list();
  const summary: RedeleteSummary = { dryRun, accountTombstones: 0, issueTombstones: 0, issueRecordsDeleted: 0, holdsReappliedFromCopy: 0, holdsLiftedFromCopy: 0, liftedHoldsDeleted: 0, holdCopies: 0, accountSteps: {}, expiredAwaitingTtl: {} };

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

  const issueTombstones = new Set(tombstones.flatMap((t) => (t.kind === "supportIssue" ? [t.id] : [])));
  const accountTombstones = new Set(tombstones.flatMap((t) => (t.kind === "account" ? [t.uid] : [])));
  const holdCopies = await deps.log.listHolds();
  summary.holdCopies = holdCopies.size;
  for (const [id, copy] of holdCopies) {
    if (issueTombstones.has(id)) continue;
    const doc = await deps.support.store.run((tx) => tx.get("supportIssues", id));
    if (!doc || accountTombstones.has(doc.uid as string)) continue;
    if (doc.accountDeleted === true && copy.liftedAt !== null && typeof doc.holdReason === "string" && doc.holdReason) {
      summary.liftedHoldsDeleted += 1;
      if (!dryRun) {
        await deps.log.write(issueTombstone(id, deps.support.now()));
        await deleteIssueAndChildren(deps.support, id);
      }
      continue;
    }
    const outcome = await restoreHoldFromCopy(deps.support, id, copy, { dryRun });
    if (outcome === "reapplied") summary.holdsReappliedFromCopy += 1;
    if (outcome === "lifted") summary.holdsLiftedFromCopy += 1;
  }

  const now = deps.support.now();
  for (const collection of SUPPORT_COLLECTION_NAMES) summary.expiredAwaitingTtl[collection] = await deps.support.store.countExpired(collection, now);
  return summary;
}
