# Account deletion request

This is a manual operator procedure, not wired into the app. Every run against production is King's call through Nora, including dry runs.
The helper also removes pre-migration seed, voter, and exposure records, with separate counts for each.

Requests normally arrive through support in the app (a `privacy_request` issue in the support dashboard, due 30 days after its `receivedAt`). Nothing in the app reads the support inbox. An email whose subject contains "Privacy Officer" is a privacy request, handled by King or whoever he designates within 30 days of receipt, with the email check in step 1 before anything is released or deleted.

1. Verify that the request comes from the account's own email. For someone who can't sign in and writes by email, nothing is released or deleted until the email they wrote from matches the account's sign-in email.
2. Find and verify the account uid.
3. With admin credentials in the server environment, dry run `deleteAccount(uid, {dryRun: true})` (lib/deletion/server) and post every returned count to Nora: `importLearning` (`votes`, `exposures`, `seed`, `legacyVoters`, `legacyExposures`) and `support` (`deleted`, `retainedHeldIssues`, `retainedRecords`, `holdsReappliedFromCopy`, `liftedHoldsDeleted`). A dry run writes nothing.
4. On King's instruction through Nora, run `deleteAccount(uid, {dryRun: false})`. It first writes the account tombstone `{kind: "account", uid, deletedAt, expireAt}` to the separate `deletion-log` Firestore database (if that write fails, nothing is deleted), then runs `deleteImportLearningUserData` and the Sophia support step. These cover import-learning and Sophia support data only; complete any other account-data steps separately.
   - Sophia records under a legal or dispute hold (`legal_requirement`, `chargeback`, `refund_dispute`, `suspected_fraud`) are not deleted. For each held issue only the issue record, its messages, its audit trail, the items the trader shared on it and the internal notes on that issue are kept, each marked `accountDeleted` and `accountDeletedAt`. Internal notes stay admin-only. Every other Sophia record of the trader is deleted, including internal notes on issues that are not held. No tombstone is written for a kept record yet.
   - When an admin lifts the hold on a kept record, it is deleted at once with all its child records, after a `{kind: "supportIssue", id, deletedAt, expireAt}` tombstone is written. Holds never lift on their own; the dashboard flags a hold for review every 90 days.
   - Every hold also has a hold copy in the `deletion-log` database at `holds/{recordId}` = `{kind, holdReason, holdStartedAt, liftedAt}`. An active copy (`liftedAt` null) has no `expireAt`; a lifted copy also gets `expireAt` = `liftedAt` + 42 days (`TOMBSTONE_RETENTION_DAYS`), so Firestore TTL removes it once no backup from before the lift is left. Placing a hold writes the copy first, then the record (if the record write fails, the copy is undone). Lifting updates the record first, then sets `liftedAt` and `expireAt` on the copy. The support dashboard shows "Hold out of sync" when the record and its copy disagree; resolve it there with "Re-apply hold" or "Lift hold" (both admin only, both audited).
   - **90-day hold review.** When the dashboard flags a hold for its 90-day review, the admin records whether it still stands. At the same review, run the orphan check.
     Orphan check: any active hold copy in deletion-log holds/ whose hold has been lifted, or whose issue no longer exists, is removed. The removal writes the 42-day deletion record (tombstone) and is logged with the date and the issue id. Until SUP-HOLD-002 adds an admin action for this, King does the removal by hand following these steps.
     1. **Find the copy.** In the Firebase console, open the `deletion-log` database (or the one `DELETION_LOG_DATABASE_ID` names) and the `holds` collection. Note every document whose `liftedAt` is null; its document id is the issue id.
     2. **Confirm it is orphaned.** In the main database, open `supportIssues/{issueId}`. It is orphaned only if that document does not exist, or it exists with no `holdReason` and its audit trail (`supportAudit` documents with that `issueId`) shows a `lift hold` entry after the last `place hold` or `re-apply hold`. If the record still has a `holdReason`, or the trail shows no lift, it is not orphaned: leave it, and resolve any "Hold out of sync" in the dashboard instead.
     3. **Write the tombstone first.** In `deletion-log`, collection `tombstones`, create the document `supportIssue__{issueId}` with exactly these fields: `kind` (string) `supportIssue`, `id` (string) the issue id, `deletedAt` (timestamp) now, and `expireAt` (timestamp) `deletedAt` + 42 days. Nothing else: no email, name or content.
     4. **Delete the copy.** Only once the tombstone is saved, delete `holds/{issueId}`.
     5. **Log it.** In the deletion log, record the date and the issue id, and that the orphan check removed the copy.
5. Record the date, uid, and returned counts in the deletion log. If a run fails, record the failure and repeat the dry run before continuing. Runs are idempotent: repeating one finishes it.
6. After verifying completion of the requested account-data work, confirm to the person that their data is deleted.

Tombstones are kept 42 days (`TOMBSTONE_RETENTION_DAYS`, lib/support/deletion-log): weekly backups are kept 35 days and point-in-time recovery 7 days, plus a 7-day margin.

Before any restore of the main database, export the deletion-log hold copies and record their count, so the restore can be checked against them:

    gcloud firestore export gs://BACKUP_BUCKET/holds-YYYY-MM-DD --project PROJECT_ID --database=deletion-log --collection-ids=holds

Record the export path and the number of documents in `holds/` (the export's document count) in the deletion log, with the date. The re-delete dry run below reports `holdCopies`; it must equal that count. If it does not, stop, import `holds/` back from the export, and tell Nora before running `--delete`.

After any restore, run the re-delete script before reopening traffic:

    node --conditions=react-server --experimental-transform-types scripts/redelete-after-restore.mts --project PROJECT_ID --dry-run
    node --conditions=react-server --experimental-transform-types scripts/redelete-after-restore.mts --project PROJECT_ID --delete

It refuses without `--project` and unless `FIREBASE_PROJECT_ID` equals it, prints counts only, and changes nothing on a second run. Post the dry run's counts to Nora, including `holdCopies`, `holdsReappliedFromCopy` and `liftedHoldsDeleted` (top level, live and kept issues) and `accountSteps.support.holdsReappliedFromCopy` and `accountSteps.support.liftedHoldsDeleted` (deleted accounts). Account tombstones re-run the same deletion steps (held Sophia records in the restored data are kept and counted); a `supportIssue` tombstone deletes that issue even if the restored copy still shows a hold. Hold precedence after a restore, strongest first: the record's own tombstone (deleted with its children); an active hold copy (`liftedAt` null: the record is kept cut down to the issue, messages, audit, shared items and internal notes, marked `accountDeleted`, with its hold fields put back from the copy, even if the backup predates the hold); a lifted hold copy (a record restored from before the lift is deleted and its tombstone written); and only with neither, the restored record's own hold fields. On accounts that were not deleted, an active copy puts the hold back on the record and a lifted copy takes it off. Sophia records whose `expireAt` has passed are only counted: Firestore TTL removes them again.

Restore check, after the dry run and before `--delete`:

1. After the dry run, the admin checks each entry in holdsReappliedFromCopy against the issue's audit trail and lifts again any hold that had been deliberately lifted.
2. Orphan check: any active hold copy in deletion-log holds/ whose hold has been lifted, or whose issue no longer exists, is removed. The removal writes the 42-day deletion record (tombstone) and is logged with the date and the issue id. Until SUP-HOLD-002 adds an admin action for this, King does the removal by hand following these steps.
    1. **Find the copy.** In the Firebase console, open the `deletion-log` database (or the one `DELETION_LOG_DATABASE_ID` names) and the `holds` collection. Note every document whose `liftedAt` is null; its document id is the issue id.
    2. **Confirm it is orphaned.** In the main database, open `supportIssues/{issueId}`. It is orphaned only if that document does not exist, or it exists with no `holdReason` and its audit trail (`supportAudit` documents with that `issueId`) shows a `lift hold` entry after the last `place hold` or `re-apply hold`. If the record still has a `holdReason`, or the trail shows no lift, it is not orphaned: leave it, and resolve any "Hold out of sync" in the dashboard instead.
    3. **Write the tombstone first.** In `deletion-log`, collection `tombstones`, create the document `supportIssue__{issueId}` with exactly these fields: `kind` (string) `supportIssue`, `id` (string) the issue id, `deletedAt` (timestamp) now, and `expireAt` (timestamp) `deletedAt` + 42 days. Nothing else: no email, name or content.
    4. **Delete the copy.** Only once the tombstone is saved, delete `holds/{issueId}`.
    5. **Log it.** In the deletion log, record the date and the issue id, and that the orphan check removed the copy.
