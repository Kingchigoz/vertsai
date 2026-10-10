# Finance QA / test data — remove before real use

Everything listed here is synthetic. It exists only in the **vertsai-dev** Firebase project and was
created to test the Finance workspace. Nothing here is a real financial record.

Keep it until testing is finished. Before Finance is used with real records (and before launch),
remove **exactly these documents and nothing else**. Do not bulk-delete by collection.

Inventory taken read-only on 2026-09-30 from Firestore (`collectionGroup` listing), and again after
the account-type QA below. At that time the accounts listed here held **all** Finance documents in
the project — there were no others.

Paths are `users/{uid}/accounts/{accountId}/{collection}/{docId}`.

## Account: QA Funded 50K — entirely synthetic

- Account id `FBF08wxD90ikQf5GLryY`, prop firm "Trade The Pool", funded, USD, created 2026-09-30.
- Created through the normal Add Account form solely for Finance QA. **The whole account is test
  data** and can be deleted once its Finance records are gone (account deletion is refused while
  any subcollection exists).

### financeEntries

| docId | category | date | amount | status | description | created by |
|---|---|---|---|---|---|---|
| b0d42d0a35554b7694ff13b61a59acd1 | activation | 2026-06-05 | 149.00 | | QA activation fee | Claude |
| 94a1b7c533fb4c3383f136a6671beee0 | platform_data | 2026-07-02 | 15.00 | | QA TradingView | Claude |
| 218a8f56fc234a9f84a569d241fdaca8 | platform_data | 2026-08-02 | 15.00 | | QA TradingView | Claude |
| b2ac4a2f0ccf4d408e44cb2260cff1a9 | software_tools | 2026-08-20 | 19.00 | | QA journal software | Claude |
| 717cf39cc3534568b53dc32f7bb26053 | payout | 2026-07-10 | 900.00 | received | QA July payout | Claude |
| 7d9f8728b3254182b1e240fcaf3b2e8b | payout | 2026-09-21 | 1,000.00 | received | QA September payout | Claude |
| 674f90c8d177432a88ed335fec7b10bf | payout | 2026-09-28 | 600.00 | rejected | QA requested payout | Claude (status later changed by you) |
| 7530e1e3ad444ac8bf039f729ebd0199 | refund | 2026-08-25 | 50.00 | | QA activation refund | Claude |
| 657a4445f2964a2194cddefd775b6491 | payout | 2026-09-30 | 10,500.00 | received | Trade The pool Payout | you, during testing |
| 0233dbee563942519f483b1258a5e4c1 | payout | 2026-09-30 | 17,500.00 | received | Apex | you, during testing |
| c0c92537722a45c9bc5d50e48a56f44c | payout | 2026-07-03 | 24,500.00 | received | Funded account paid | you, during testing |
| 2fd1dc4c62bb4839a2dc610a8cd3753e | payout | 2026-09-30 | 13,425.60 | received | payout ahhja | you, during testing |
| 50a0e77b7a9e4981856ab4989273767c | other_cost | 2026-09-02 | 12.34 | | QA pagination record | Claude, added 2026-09-30 to push the ledger past one page (13 rows) |

### payoutAllocations (docId = the payout it belongs to)

`7d9f8728b3254182b1e240fcaf3b2e8b`, `717cf39cc3534568b53dc32f7bb26053`,
`657a4445f2964a2194cddefd775b6491`, `c0c92537722a45c9bc5d50e48a56f44c`,
`0233dbee563942519f483b1258a5e4c1`, `2fd1dc4c62bb4839a2dc610a8cd3753e`

### financeSettings

`allocationPlan` (40 / 25 / 20 / 10 / 5) — synthetic.

## Account: MAX50 — real account, synthetic Finance records only

- Account id `EyDY4g90wON3l4FF4cyz`, evaluation. **The account itself is yours and is not test data.
  Do not delete the account.** Only the Finance records below are synthetic.
- Side effect to know: because Finance records exist, MAX50's currency and account type are locked
  in the edit form. Removing these records unlocks them.

| collection | docId | what | amount | note |
|---|---|---|---|---|
| financeEntries | 797b5cae8f404987ade6788e49605537 | reset, 2026-08-14, "QA reset", linked to the evaluation below | 75.00 | Claude |
| financeEntries | 29a5dfc4d46a46a197e4d0324a0452ae-fee | evaluation fee, 2026-08-01 | 97.00 | Claude; deleted with its evaluation |
| financeEvaluations | 29a5dfc4d46a46a197e4d0324a0452ae | evaluation started 2026-08-01, notes "QA evaluation" | — | Claude; status later set to passed by you |

## Accounts added 2026-09-30 for account-type QA (Phase 2) — entirely synthetic

Created through the normal Add Account form, with your approval, to test each kind of account's
Finance workspace without using your real accounts. **Each whole account is test data.**

| account | type | account id | Finance records | purpose |
|---|---|---|---|---|
| QA Evaluation (empty) | evaluation, prop firm "QA Firm", $25,000, USD | `0DFZwHR74O7mvj0Kbket` | none (an evaluation was added and deleted again during testing) | an evaluation account with no Finance records: empty-account workspace, Payouts/Allocation funded-only guidance |
| QA Personal (empty) | personal, USD, $10,000 | `exE9vFyEopOlouUDPyEI` | none | a personal account with no Finance records: empty-account workspace, empty Withdrawals/Allocation |
| QA Personal (populated) | personal, USD, $10,000 | `basBElUrTy4vI7nXW0Qx` | below | deposits, withdrawals, allocation, Overview cash flow |

### QA Personal (populated) — financeEntries

| docId | category | date | amount | status | description | created by |
|---|---|---|---|---|---|---|
| deffd4c003d44c2093a16f1df68eefdf | withdrawal | 2026-09-12 | 1,250.00 | completed | QA transfer to bank | Claude |
| 8172380d14344db298918dc8905e2a41 | withdrawal | 2026-10-01 | 300.00 | pending | QA pending withdrawal | Claude |
| 0611be5100ff4554ae99dcf0101af1d9 | platform_data | 2026-10-01 | 49.00 | | QA market data | Claude |
| a1e16b289aee4f6a93a19bdbad0dc06d | deposit | 2026-10-01 | 25,000.00 | | Deposit | you, during testing, as `platform_data` "Platform / Data"; reclassified to `deposit` by Claude on 2026-10-01 with your approval (edited in place through the Edit dialog, revision 2; description re-defaulted to the new category) |

This is the deterministic QA state for personal cash flow. With **All time** selected the Overview
must read: **Deposited $25,000.00**, **Withdrawn $1,250.00** ($300.00 pending, not counted),
**Expenses $49.00**, **Net cash flow −$23,799.00** (1,250 − 25,000 − 49). Only the completed
$1,250.00 withdrawal is allocatable; the deposit, the expense and the pending withdrawal never are.

(A completed $400.00 "QA August withdrawal" and its allocation were created and then deleted to
test that deleting a withdrawal removes its allocation; the inventory confirms neither remains.)

### QA Personal (populated) — payoutAllocations (docId = the withdrawal it belongs to)

`deffd4c003d44c2093a16f1df68eefdf` — 60% Personal income / 20% Savings / 20% Taxes.

## Removal order (when the time comes)

1. MAX50: delete the reset `797b5cae…` first (an evaluation with linked charges refuses deletion),
   then delete the evaluation `29a5dfc4…`, which removes its fee entry with it.
2. QA Funded 50K: delete each payout (its allocation is removed with it), the remaining entries,
   and `financeSettings/allocationPlan`; then delete the account.
3. QA Personal (populated): delete the withdrawal `deffd4c0…` (its allocation is removed with it),
   then the other three entries (including the deposit `a1e16b28…`); then delete the account. QA Personal (empty) and QA Evaluation
   (empty) hold no Finance records and can be deleted directly.
4. Re-run the read-only inventory and confirm zero Finance documents remain before real use.

Any record added for further testing must be appended here with its docId.

## Account: QA Coach (synthetic) — Coach QA account, synthetic Finance records

- Account id `ROil3YDwPBTqH5ULubmp` (cash). The whole account is Coach QA data (see `docs/coach-qa-data.md`).
- Added 2026-10-06 through the Withdrawals form, to verify Coach Finance awareness (Finance around a day, and
  trading before and after each withdrawal).

| collection | docId | what | amount | status | description |
|---|---|---|---|---|---|
| financeEntries | 07f237e02c914f30a4b5c72b06b9ff68 | withdrawal, 2026-09-25 | 500.00 | completed | QA withdrawal (synthetic QA) |
| financeEntries | 74d2edbdce3d45c086e20291482f77d7 | withdrawal, 2026-10-01 | 300.00 | completed | QA withdrawal 2 (synthetic QA) |
