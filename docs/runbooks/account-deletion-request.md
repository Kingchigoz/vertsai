# Account deletion request

This is a manual operator procedure, not wired into the app. Every run against production is King's call through Nora, including dry runs.
The helper also removes pre-migration seed, voter, and exposure records, with separate counts for each.

1. Verify that the request comes from the account's own email.
2. Find and verify the account uid.
3. With admin credentials in the server environment, dry run `deleteImportLearningUserData(uid, {dryRun: true})` and post all five returned counts (`votes`, `exposures`, `seed`, `legacyVoters`, `legacyExposures`) to Nora.
4. On King's instruction through Nora, run `deleteImportLearningUserData(uid, {dryRun: false})`. This helper covers only import-learning data (new private votes and exposures, plus pre-migration seed, voter and exposure records); complete any other account-data steps separately.
5. Record the date, uid, and returned counts in the deletion log. If a run fails, record the failure and repeat the dry run before continuing.
6. After verifying completion of the requested account-data work, confirm to the person that their data is deleted.
