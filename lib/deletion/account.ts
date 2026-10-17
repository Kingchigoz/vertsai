/**
 * CR-010 / SUP-001: account deletion, in one ordered list of steps (docs/runbooks/account-deletion-
 * request.md). The live run and the after-restore re-delete (scripts/redelete-after-restore.mts)
 * both run exactly this list, so the two can never drift apart.
 *
 * Order: the tombstone is written FIRST, in the separate deletion-log database. If that write
 * fails, nothing is deleted and the run fails loudly. Every step is idempotent, so a run that
 * stops part-way is finished by running it again. A dry run writes nothing, tombstone included.
 */
import { accountTombstone, type TombstoneLog } from "../support/deletion-log.ts";

export interface AccountDeletionStep {
  name: string;
  run(uid: string, options: { dryRun: boolean }): Promise<Record<string, number>>;
}

export interface AccountDeletionDeps {
  log: TombstoneLog;
  steps: readonly AccountDeletionStep[];
  now: () => Date;
}

export async function deleteAccountData(
  deps: AccountDeletionDeps,
  uid: string,
  { dryRun = false, writeTombstone = true }: { dryRun?: boolean; writeTombstone?: boolean } = {},
): Promise<Record<string, Record<string, number>>> {
  if (typeof uid !== "string" || !uid.trim()) throw new TypeError("uid is required");
  if (typeof dryRun !== "boolean") throw new TypeError("dryRun must be a boolean");
  if (!dryRun && writeTombstone) await deps.log.write(accountTombstone(uid, deps.now()));
  const counts: Record<string, Record<string, number>> = {};
  for (const step of deps.steps) counts[step.name] = await step.run(uid, { dryRun });
  return counts;
}
